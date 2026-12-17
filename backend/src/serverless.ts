import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';
import { runCleanup } from './jobs/cleanup.js';

/**
 * Handler serverless (Vercel Functions).
 *
 * App Express dibuat sekali per instance (module scope) supaya koneksi
 * Prisma singleton dipakai ulang antar-request hangat. Request datang
 * sebagai /api/* (rewrite vercel.json); awalan /api dipotong supaya
 * rute Express tetap /auth, /sync, /health, dst. seperti di Docker.
 *
 * Tidak ada proses persisten, jadi cleanup token kedaluwarsa yang di
 * server.ts jalan harian diganti cleanup oportunistik: paling sering
 * sekali per jam per instance, ditunggu sebelum request diteruskan
 * (serverless membekukan proses sesudah respons, jadi fire-and-forget
 * tidak bisa diandalkan). Kegagalan cleanup tidak menggagalkan request.
 */
const app = createApp();

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
let lastCleanupAt = 0;

async function maybeCleanup(now: number): Promise<void> {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  // Tandai dulu supaya request bersamaan tidak menjalankan dobel.
  lastCleanupAt = now;
  try {
    await runCleanup(new Date(now));
  } catch (err) {
    console.error(
      '[cleanup] gagal:',
      err instanceof Error ? err.message : 'unknown',
    );
  }
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.url === '/api') {
    req.url = '/';
  } else if (req.url?.startsWith('/api/')) {
    req.url = req.url.slice('/api'.length);
  }
  await maybeCleanup(Date.now());
  app(req, res);
}
