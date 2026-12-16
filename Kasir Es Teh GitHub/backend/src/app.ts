import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { authRouter } from './modules/auth/auth.routes';
import { cashiersRouter } from './modules/cashiers/cashiers.routes';
import { requireAuth } from './middleware/requireAuth';
import { asyncHandler, errorHandler, notFoundHandler } from './middleware/errorHandler';
import * as authService from './modules/auth/auth.service';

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

  // CORS hanya origin frontend resmi, dengan credentials untuk cookie
  // refresh (spec 8.10).
  app.use(
    cors({
      origin: env.APP_ORIGIN,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.use(cookieParser());
  // Body dibatasi ±10 KB (spec 8.11); semua endpoint API memang kecil.
  app.use(express.json({ limit: '10kb' }));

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
