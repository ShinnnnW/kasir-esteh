import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler, errors } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  setRefreshCookie,
} from './tokens.js';
import * as authService from './auth.service.js';
import type { LoginResult } from './auth.service.js';

// ------------------------------------------------------------ rate limit ---

function jsonRateLimitHandler(_req: Request, res: Response) {
  const err = errors.tooMany();
  res.status(err.status).json({ error: { code: err.code, message: err.message } });
}

// Batas per IP (spec 8.5): 20 gagal login / 15 menit.
// Batas per email (5 gagal / 15 menit) dihitung dari login_attempts
// di auth.service, karena harus bertahan antar-restart server.
const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: jsonRateLimitHandler,
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: jsonRateLimitHandler,
});

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: jsonRateLimitHandler,
});

const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: jsonRateLimitHandler,
});

const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: jsonRateLimitHandler,
});

// -------------------------------------------------------------- validasi ---

const emailSchema = z
  .string({ required_error: 'Email wajib diisi.' })
  .trim()
  .max(254, 'Format email belum benar. Contoh: nama@email.com')
  .email('Format email belum benar. Contoh: nama@email.com');

const nameSchema = (label: string) =>
  z
    .string({ required_error: `${label} wajib diisi.` })
    .trim()
    .min(1, `${label} wajib diisi.`)
    .max(100, `${label} maksimal 100 karakter.`);

// Kebijakan panjang/umum dicek di service (pesan persis tabel 11);
// di sini cukup pastikan string dan tidak absurd untuk argon2.
const newPasswordSchema = z
  .string({ required_error: 'Password wajib diisi.' })
  .min(1, 'Password wajib diisi.')
  .max(1024, 'Password maksimal 128 karakter.');

const setupOwnerSchema = z.object({
  shopName: nameSchema('Nama toko'),
  fullName: nameSchema('Nama pemilik'),
  email: emailSchema,
  password: newPasswordSchema,
});

const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ required_error: 'Password wajib diisi.' })
    .min(1, 'Password wajib diisi.')
    .max(1024, 'Password maksimal 128 karakter.'),
});

const forgotSchema = z.object({ email: emailSchema });

const resetSchema = z.object({
  token: z.string({ required_error: 'Tautan reset sudah tidak berlaku. Minta tautan baru.' }).min(1),
  password: newPasswordSchema,
});

const changePasswordSchema = z.object({
  currentPassword: z
    .string({ required_error: 'Password lama wajib diisi.' })
    .min(1, 'Password lama wajib diisi.')
    .max(1024, 'Password maksimal 128 karakter.'),
  newPassword: newPasswordSchema,
});

// ----------------------------------------------------------------- rute ---

// Klien APK (WebView file://) tidak bisa mengandalkan cookie refresh,
// jadi APK menandai diri dengan header x-kasir-client: apk dan menerima
// refreshToken di body JSON untuk disimpan sendiri, lalu mengirimnya
// balik lewat header x-refresh-token. Web tanpa header itu tidak pernah
// menerima refreshToken di body (tetap cookie httpOnly saja).
function isApkClient(req: Request): boolean {
  const header = req.headers['x-kasir-client'];
  return typeof header === 'string' && header.trim().toLowerCase() === 'apk';
}

// Token refresh mentah: cookie didahulukan, header x-refresh-token
// (jalur APK) dipakai bila cookie tidak ada.
function rawRefreshToken(req: Request): string | undefined {
  const cookie = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE_NAME];
  if (cookie) return cookie;
  const header = req.headers['x-refresh-token'];
  if (typeof header === 'string' && header.trim() !== '' && header.length <= 512) {
    return header.trim();
  }
  return undefined;
}

function sendLoginResult(req: Request, res: Response, result: LoginResult, status = 200) {
  setRefreshCookie(res, result.refreshToken);
  res.status(status).json({
    accessToken: result.accessToken,
    user: result.user,
    shop: result.shop,
    ...(isApkClient(req) ? { refreshToken: result.refreshToken } : {}),
  });
}

export const authRouter = Router();

authRouter.get(
  '/setup-status',
  asyncHandler(async (_req, res) => {
    res.json(await authService.getSetupStatus());
  }),
);

authRouter.post(
  '/setup-owner',
  setupLimiter,
  asyncHandler(async (req, res) => {
    const body = setupOwnerSchema.parse(req.body);
    const result = await authService.setupOwner(body, req.headers['user-agent']);
    sendLoginResult(req, res, result, 201);
  }),
);

authRouter.post(
  '/login',
  loginIpLimiter,
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const result = await authService.login(body, req.ip, req.headers['user-agent']);
    sendLoginResult(req, res, result);
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const result = await authService.refresh(rawRefreshToken(req), req.headers['user-agent']);
    sendLoginResult(req, res, result);
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    await authService.logout(rawRefreshToken(req));
    clearRefreshCookie(res);
    res.status(204).send();
  }),
);

authRouter.post(
  '/forgot-password',
  forgotLimiter,
  asyncHandler(async (req, res) => {
    const body = forgotSchema.parse(req.body);
    await authService.forgotPassword(body.email);
    // Respons selalu sama, email ada atau tidak (spec 8.8).
    res.json({
      message:
        'Jika email terdaftar, tautan reset sudah dikirim. Cek kotak masuk dan folder spam.',
    });
  }),
);

authRouter.post(
  '/reset-password',
  resetLimiter,
  asyncHandler(async (req, res) => {
    const body = resetSchema.parse(req.body);
    await authService.resetPassword(body.token, body.password);
    res.json({ message: 'Password berhasil diganti. Masuk dengan password baru.' });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  changePasswordLimiter,
  asyncHandler(async (req, res) => {
    const body = changePasswordSchema.parse(req.body);
    const result = await authService.changePassword(
      req.authUser!.id,
      rawRefreshToken(req),
      body.currentPassword,
      body.newPassword,
      req.headers['user-agent'],
    );
    if (result.refreshToken) setRefreshCookie(res, result.refreshToken);
    res.json({
      accessToken: result.accessToken,
      user: result.user,
      shop: result.shop,
      ...(isApkClient(req) && result.refreshToken
        ? { refreshToken: result.refreshToken }
        : {}),
    });
  }),
);
