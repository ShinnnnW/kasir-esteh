import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { appOrigins, env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { cashiersRouter } from './modules/cashiers/cashiers.routes.js';
import { syncRouter } from './modules/sync/sync.routes.js';
import { requireAuth } from './middleware/requireAuth.js';
import { asyncHandler, errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import * as authService from './modules/auth/auth.service.js';

export function createApp() {
  const app = express();

  // Di belakang Caddy: req.ip harus IP asli klien untuk rate limit.
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  // Header keamanan + HSTS (spec 8.9). API JSON saja, CSP tidak relevan
  // untuk respons API; dimatikan agar tidak mengganggu frontend statis
  // yang disajikan Caddy dari domain yang sama.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      hsts: { maxAge: 31536000, includeSubDomains: true, preload: false },
    }),
  );

  // CORS: origin frontend resmi dari APP_ORIGIN (boleh beberapa, dipisah
  // koma) diizinkan dengan credentials untuk cookie refresh (spec 8.10).
  // Origin 'null' (APK WebView file://) juga diizinkan, tetapi TANPA
  // credentials: APK memakai token lewat header, bukan cookie. Request
  // tanpa header Origin (curl, health check) diteruskan apa adanya.
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const isAppOrigin =
        origin !== undefined &&
        (appOrigins.includes(origin) ||
          /^https:\/\/kasir-es-teh-github[a-z0-9-]*\.vercel\.app$/.test(origin));
      const allowed = origin === undefined || origin === 'null' || isAppOrigin;
      callback(null, {
        origin: allowed,
        credentials: isAppOrigin,
        methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
        allowedHeaders: [
          'Content-Type',
          'Authorization',
          'X-Refresh-Token',
          'X-Kasir-Client',
        ],
      });
    }),
  );

  app.use(cookieParser());

  // Log ringkas tanpa query string/body: password & token tidak pernah
  // masuk log (spec 8.3).
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      console.log(
        `[api] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`,
      );
    });
    next();
  });

  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        res.json({ status: 'ok' });
      } catch {
        res.status(503).json({
          error: { code: 'UNAVAILABLE', message: 'Database belum siap.' },
        });
      }
    }),
  );

  // Sync antar-device: body bisa besar (produk bergambar, ratusan
  // entitas), jadi limit khusus 4 MB hanya untuk /sync
  // (di bawah batas body Vercel Functions 4,5 MB; frontend memecah
  // batch push supaya tidak ditolak platform). Endpoint lain
  // tetap ±10 KB (spec 8.11).
  app.use('/sync', express.json({ limit: '4mb' }), syncRouter);
  app.use(express.json({ limit: '10kb' }));

  app.use('/auth', authRouter);
  app.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(await authService.getMe(req.authUser!.id));
    }),
  );
  app.use('/cashiers', cashiersRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
