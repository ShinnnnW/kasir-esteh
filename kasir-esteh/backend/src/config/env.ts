import 'dotenv/config';
import { z } from 'zod';

/**
 * Validasi environment dengan zod (spec bagian 12).
 * Rahasia hanya dari environment server, tidak pernah dari kode/repo.
 */
const optionalNonEmpty = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === '' ? undefined : v));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL wajib diisi'),

  // Minimal 32 byte acak (spec bagian 12).
  JWT_SECRET: z
    .string()
    .refine((v) => Buffer.byteLength(v, 'utf8') >= 32, {
      message: 'JWT_SECRET minimal 32 byte. Buat dengan: openssl rand -base64 48',
    }),

  // Origin frontend resmi yang diizinkan CORS. Boleh beberapa origin
  // dipisah koma, contoh:
  // APP_ORIGIN=https://kasir.vercel.app,https://kasir.tokoku.com
  // Origin pertama dipakai sebagai basis tautan reset password.
  APP_ORIGIN: z
    .string()
    .trim()
    .min(1, 'APP_ORIGIN wajib diisi, contoh https://app.tokoku.com')
    .refine(
      (v) =>
        v
          .split(',')
          .map((part) => part.trim())
          .every((part) => {
            try {
              const url = new URL(part);
              return url.protocol === 'http:' || url.protocol === 'https:';
            } catch {
              return false;
            }
          }),
      {
        message:
          'APP_ORIGIN harus URL http/https, boleh beberapa dipisah koma. Contoh https://app.tokoku.com',
      },
    ),

  // Kosongkan bila frontend & API satu domain. Isi ".tokoku.com" bila
  // frontend app.tokoku.com dan API api.tokoku.com.
  COOKIE_DOMAIN: optionalNonEmpty,
  // "lax" untuk domain induk sama; "none" hanya bila terpaksa beda domain
  // (spec bagian 2). "none" selalu dipasangkan dengan Secure.
  COOKIE_SAMESITE: z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase() : v), z.enum(['lax', 'none', 'strict'])).default('lax'),
  // Default true (wajib di produksi/HTTPS). Hanya matikan untuk dev lokal
  // non-localhost tanpa HTTPS.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),

  // Di belakang Caddy: 1 hop proxy, supaya req.ip (rate limit) benar.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),

  // SMTP opsional. Tanpa SMTP, forgot-password tetap balas generik dan
  // pemilik reset lewat scripts/reset-owner-password.ts (spec 4.3).
  SMTP_HOST: optionalNonEmpty,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: optionalNonEmpty,
  SMTP_PASS: optionalNonEmpty,
  MAIL_FROM: optionalNonEmpty,
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const detail = parsed.error.issues
    .map((i) => `- ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  // Sengaja tidak mencetak nilai env (bisa berisi rahasia).
  throw new Error(`Environment backend belum benar:\n${detail}`);
}

export const env = parsed.data;
export type Env = typeof env;

/**
 * Daftar origin CORS dari APP_ORIGIN (dipisah koma), dinormalisasi ke
 * bentuk origin murni (skema + host + port, tanpa path/slash akhir)
 * supaya cocok persis dengan header Origin dari browser.
 */
export const appOrigins: string[] = [
  ...new Set(
    env.APP_ORIGIN.split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => new URL(part).origin),
  ),
];

export const smtpConfigured = Boolean(env.SMTP_HOST && env.MAIL_FROM);
