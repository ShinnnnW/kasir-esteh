import { prisma } from '../lib/prisma.js';

/**
 * Pembersihan harian (spec bagian 9):
 * - refresh token yang sudah kedaluwarsa (yang tercabut tapi belum
 *   kedaluwarsa SENGAJA disimpan, supaya pemakaian ulang tetap terdeteksi),
 * - token reset kedaluwarsa,
 * - login_attempts lebih dari 30 hari.
 * Dijalankan dari server.ts tiap 24 jam, dan bisa manual:
 *   node dist/src/jobs/cleanup.js
 */
export async function runCleanup(now: Date = new Date()) {
  const attemptsCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [refresh, reset, attempts] = await prisma.$transaction([
    prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: attemptsCutoff } } }),
  ]);
  return {
    refreshTokensDeleted: refresh.count,
    resetTokensDeleted: reset.count,
    loginAttemptsDeleted: attempts.count,
  };
}

// Guard typeof: file ini juga diimpor handler serverless yang jalan
// sebagai ESM di Vercel (root package.json "type":"module"), di sana
// require/module tidak ada. Jalan manual tetap lewat build CJS Docker.
if (
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module
) {
  runCleanup()
    .then((result) => {
      console.log('[cleanup] selesai:', result);
    })
    .catch((err: unknown) => {
      console.error('[cleanup] gagal:', err instanceof Error ? err.message : 'unknown');
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
