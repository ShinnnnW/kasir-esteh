import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { warmupDummyHash } from './modules/auth/password.js';
import { runCleanup } from './jobs/cleanup.js';

async function main() {
  // Siapkan hash palsu sejak awal supaya login pertama berwaktu wajar.
  await warmupDummyHash();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`[api] Kasir Es Teh backend jalan di port ${env.PORT} (${env.NODE_ENV})`);
  });

  // Pembersihan token/percobaan lama: sekali setelah 1 menit, lalu harian.
  const runCleanupSafe = () => {
    runCleanup()
      .then((r) => console.log('[cleanup] selesai:', r))
      .catch((err: unknown) =>
        console.error('[cleanup] gagal:', err instanceof Error ? err.message : 'unknown'),
      );
  };
  const firstTimer = setTimeout(runCleanupSafe, 60_000);
  firstTimer.unref();
  const dailyTimer = setInterval(runCleanupSafe, 24 * 60 * 60 * 1000);
  dailyTimer.unref();

  const shutdown = (signal: string) => {
    console.log(`[api] ${signal}, menutup server...`);
    server.close(() => {
      prisma
        .$disconnect()
        .catch(() => undefined)
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error('[api] gagal start:', err instanceof Error ? err.message : 'unknown');
  process.exit(1);
});
