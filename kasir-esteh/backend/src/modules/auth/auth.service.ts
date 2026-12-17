import { randomUUID } from 'node:crypto';
import { Prisma, type Shop, type User } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { appOrigins } from '../../config/env.js';
import { AppError, errors } from '../../middleware/errorHandler.js';
import {
  assertPasswordPolicy,
  hashPassword,
  verifyAgainstDummy,
  verifyPassword,
} from './password.js';
import {
  REFRESH_TOKEN_TTL_MS,
  RESET_TOKEN_TTL_MS,
  generateOpaqueToken,
  hashOpaqueToken,
  signAccessToken,
} from './tokens.js';
import { sendPasswordResetEmail } from '../../lib/mailer.js';

type Db = typeof prisma | Prisma.TransactionClient;
type UserWithShop = User & { shop: Shop };

export interface LoginResult {
  accessToken: string;
  user: { id: string; fullName: string; role: User['role']; mustChangePassword: boolean };
  shop: { name: string };
  /** Token mentah untuk cookie; hanya masuk body JSON untuk klien APK
   *  (header x-kasir-client: apk), tidak pernah untuk web. */
  refreshToken: string;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES_PER_EMAIL = 5;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toLoginResult(user: UserWithShop, refreshToken: string): LoginResult {
  return {
    accessToken: signAccessToken(user),
    user: {
      id: user.id,
      fullName: user.fullName,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
    shop: { name: user.shop.name },
    refreshToken,
  };
}

/** Buat refresh token baru (keluarga baru bila familyId tidak diberikan). */
async function issueRefreshToken(
  db: Db,
  userId: string,
  userAgent: string | undefined,
  familyId: string = randomUUID(),
): Promise<string> {
  const raw = generateOpaqueToken();
  await db.refreshToken.create({
    data: {
      userId,
      familyId,
      tokenHash: hashOpaqueToken(raw),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      userAgent: userAgent?.slice(0, 512),
    },
  });
  return raw;
}

/**
 * Cabut sesi secara administratif (ganti/reset password, nonaktifkan,
 * pemakaian ulang terdeteksi): baris token DIHAPUS. Alasan: perangkat lain
 * yang sah akan mencoba refresh dengan token lamanya setelah password
 * diganti; itu bukan tanda pencurian dan tidak boleh mencabut sesi yang
 * masih sah. Hanya token yang dicabut karena ROTASI yang ditandai
 * revoked_at, dan pemakaian ulang token rotasi itulah tanda pencurian
 * yang mencabut seluruh sesi (spec bagian 5.2).
 */
export async function revokeAllRefreshTokens(
  db: Db,
  userId: string,
  exceptFamilyId?: string,
): Promise<void> {
  await db.refreshToken.deleteMany({
    where: {
      userId,
      ...(exceptFamilyId ? { familyId: { not: exceptFamilyId } } : {}),
    },
  });
}

// ---------------------------------------------------------------- setup ---

export async function getSetupStatus(): Promise<{ needsSetup: boolean }> {
  const shop = await prisma.shop.findFirst({ select: { id: true } });
  return { needsSetup: shop === null };
}

export async function setupOwner(
  input: { shopName: string; fullName: string; email: string; password: string },
  userAgent: string | undefined,
): Promise<LoginResult> {
  const existing = await prisma.shop.findFirst({ select: { id: true } });
  if (existing) {
    throw errors.conflict('Toko sudah terdaftar. Masuk dengan akun pemilik.');
  }
  assertPasswordPolicy(input.password);
  const passwordHash = await hashPassword(input.password);
  const email = normalizeEmail(input.email);

  try {
    // Transaksi + batasan unik singleton: dua permintaan bersamaan hanya
    // satu yang berhasil membuat toko (spec 8.14).
    return await prisma.$transaction(async (tx) => {
      const shop = await tx.shop.create({ data: { name: input.shopName.trim() } });
      const user = await tx.user.create({
        data: {
          shopId: shop.id,
          fullName: input.fullName.trim(),
          email,
          passwordHash,
          role: 'OWNER',
          mustChangePassword: false,
          lastLoginAt: new Date(),
        },
      });
      const refreshToken = await issueRefreshToken(tx, user.id, userAgent);
      return toLoginResult({ ...user, shop }, refreshToken);
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const target = JSON.stringify(err.meta?.target ?? '');
      if (target.includes('email')) {
        throw errors.conflict('Email sudah dipakai akun lain. Pakai email lain.');
      }
      throw errors.conflict('Toko sudah terdaftar. Masuk dengan akun pemilik.');
    }
    throw err;
  }
}

// ---------------------------------------------------------------- login ---

async function recentFailureCount(email: string): Promise<number> {
  const windowStart = new Date(Date.now() - LOGIN_WINDOW_MS);
  const lastSuccess = await prisma.loginAttempt.findFirst({
    where: { email, success: true, createdAt: { gte: windowStart } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return prisma.loginAttempt.count({
    where: {
      email,
      success: false,
      createdAt: { gte: lastSuccess ? lastSuccess.createdAt : windowStart },
    },
  });
}

async function recordAttempt(email: string, ip: string | undefined, success: boolean) {
  await prisma.loginAttempt.create({ data: { email, ip: ip ?? null, success } });
}

export async function login(
  input: { email: string; password: string },
  ip: string | undefined,
  userAgent: string | undefined,
): Promise<LoginResult> {
  const email = normalizeEmail(input.email);

  if ((await recentFailureCount(email)) >= LOGIN_MAX_FAILURES_PER_EMAIL) {
    throw errors.tooMany();
  }

  const user = await prisma.user.findUnique({
    where: { email },
    include: { shop: true },
  });

  if (!user) {
    // Tetap verifikasi argon2 ke hash palsu (spec 8.4).
    await verifyAgainstDummy(input.password);
    await recordAttempt(email, ip, false);
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      'Email atau password salah. Periksa lagi atau pilih Lupa password.',
    );
  }

  const passwordOk = await verifyPassword(user.passwordHash, input.password);
  if (!passwordOk) {
    await recordAttempt(email, ip, false);
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      'Email atau password salah. Periksa lagi atau pilih Lupa password.',
    );
  }

  if (!user.isActive) {
    await recordAttempt(email, ip, false);
    throw errors.accountInactive();
  }

  await recordAttempt(email, ip, true);
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
    include: { shop: true },
  });
  const refreshToken = await issueRefreshToken(prisma, user.id, userAgent);
  return toLoginResult(updated, refreshToken);
}

// -------------------------------------------------------------- refresh ---

export async function refresh(
  rawToken: string | undefined,
  userAgent: string | undefined,
): Promise<LoginResult> {
  if (!rawToken) throw errors.unauthorized();

  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashOpaqueToken(rawToken) },
    include: { user: { include: { shop: true } } },
  });
  if (!row) throw errors.unauthorized();

  if (row.revokedAt) {
    // Token yang sudah dicabut dipakai lagi = tanda dicuri.
    // Cabut SELURUH sesi user itu dan paksa login ulang (spec bagian 5.2).
    await revokeAllRefreshTokens(prisma, row.userId);
    throw errors.unauthorized();
  }
  if (row.expiresAt.getTime() <= Date.now()) throw errors.unauthorized();

  if (!row.user.isActive) {
    await revokeAllRefreshTokens(prisma, row.userId);
    throw errors.accountInactive();
  }

  // Klaim token lama secara atomik; kalah balapan = pemakaian ulang.
  const claimed = await prisma.refreshToken.updateMany({
    where: { id: row.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (claimed.count === 0) {
    await revokeAllRefreshTokens(prisma, row.userId);
    throw errors.unauthorized();
  }

  const refreshToken = await issueRefreshToken(prisma, row.userId, userAgent, row.familyId);
  return toLoginResult(row.user, refreshToken);
}

export async function logout(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashOpaqueToken(rawToken) },
    select: { familyId: true },
  });
  if (!row) return;
  // Logout = pencabutan administratif: hapus keluarga token ini.
  await prisma.refreshToken.deleteMany({ where: { familyId: row.familyId } });
}

// ------------------------------------------------------- lupa / reset ---

export async function forgotPassword(rawEmail: string): Promise<void> {
  const email = normalizeEmail(rawEmail);
  // Token selalu dibuat (kerja yang sama) walau email tidak terdaftar,
  // supaya waktu respons mirip (spec 8.8). Hanya disimpan+dikirim bila
  // user ada, aktif, dan OWNER — kasir tidak menerima email reset.
  const rawToken = generateOpaqueToken();
  const tokenHash = hashOpaqueToken(rawToken);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive || user.role !== 'OWNER') return;

  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      },
    }),
  ]);

  // Tautan reset memakai origin pertama APP_ORIGIN.
  const resetUrl = `${appOrigins[0]}/reset-password?token=${encodeURIComponent(rawToken)}`;
  // Tidak di-await: pengiriman email tidak boleh membuat waktu respons
  // berbeda mencolok, dan kegagalan SMTP tidak mengubah respons generik.
  sendPasswordResetEmail(user.email, resetUrl).catch((err: unknown) => {
    console.error(
      '[mailer] gagal mengirim email reset:',
      err instanceof Error ? err.message : 'unknown',
    );
  });
}

export async function resetPassword(rawToken: string, newPassword: string): Promise<void> {
  assertPasswordPolicy(newPassword);
  const invalid = () =>
    new AppError(400, 'INVALID_RESET_TOKEN', 'Tautan reset sudah tidak berlaku. Minta tautan baru.');

  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashOpaqueToken(rawToken) },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) throw invalid();

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    // Klaim sekali pakai secara atomik.
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) throw invalid();
    await tx.user.update({
      where: { id: row.userId },
      data: {
        passwordHash,
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      },
    });
    await revokeAllRefreshTokens(tx, row.userId);
  });
}

// --------------------------------------------------------- ganti password ---

export interface ChangePasswordResult extends Omit<LoginResult, 'refreshToken'> {
  /** Token refresh baru untuk sesi saat ini; null bila tidak ada cookie. */
  refreshToken: string | null;
}

export async function changePassword(
  userId: string,
  currentRawRefreshToken: string | undefined,
  oldPassword: string,
  newPassword: string,
  userAgent: string | undefined,
): Promise<ChangePasswordResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { shop: true },
  });
  if (!user) throw errors.unauthorized();

  const oldOk = await verifyPassword(user.passwordHash, oldPassword);
  if (!oldOk) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Password lama salah. Periksa lagi.');
  }
  assertPasswordPolicy(newPassword);
  const passwordHash = await hashPassword(newPassword);

  // Kenali keluarga sesi saat ini dari cookie supaya sesi ini tetap hidup
  // (dirotasi), sedangkan semua sesi lain dicabut (spec 4.6).
  let currentFamilyId: string | undefined;
  let currentTokenId: string | undefined;
  if (currentRawRefreshToken) {
    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashOpaqueToken(currentRawRefreshToken) },
      select: { id: true, familyId: true, userId: true, revokedAt: true },
    });
    if (row && row.userId === userId && !row.revokedAt) {
      currentFamilyId = row.familyId;
      currentTokenId = row.id;
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      },
      include: { shop: true },
    });
    await revokeAllRefreshTokens(tx, userId, currentFamilyId);

    let refreshToken: string | null = null;
    if (currentFamilyId && currentTokenId) {
      await tx.refreshToken.update({
        where: { id: currentTokenId },
        data: { revokedAt: new Date() },
      });
      refreshToken = await issueRefreshToken(tx, userId, userAgent, currentFamilyId);
    }
    const { refreshToken: _ignored, ...rest } = toLoginResult(updated, refreshToken ?? '');
    return { ...rest, refreshToken };
  });
}

// ------------------------------------------------------------------- me ---

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { shop: true },
  });
  if (!user) throw errors.unauthorized();
  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
    shop: { name: user.shop.name },
  };
}
