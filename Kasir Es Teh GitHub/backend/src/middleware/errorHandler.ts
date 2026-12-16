import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

/** Error aplikasi dengan status + kode + pesan bahasa Indonesia. */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const errors = {
  validation: (message: string) => new AppError(400, 'VALIDATION_ERROR', message),
  unauthorized: (message = 'Sesi sudah berakhir. Masuk lagi untuk lanjut.') =>
    new AppError(401, 'UNAUTHORIZED', message),
  accountInactive: () =>
    new AppError(401, 'ACCOUNT_INACTIVE', 'Akun ini sudah dinonaktifkan. Hubungi pemilik toko.'),
  forbiddenOwnerOnly: () =>
    new AppError(403, 'FORBIDDEN', 'Halaman ini hanya untuk pemilik.'),
  notFound: (message = 'Data tidak ditemukan.') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message: string) => new AppError(409, 'CONFLICT', message),
  tooMany: () =>
    new AppError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Terlalu banyak percobaan. Coba lagi dalam beberapa menit.',
    ),
};

/** Bungkus handler async supaya error diteruskan ke errorHandler. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// Bentuk error selalu { error: { code, message } } (spec bagian 10).
// Tidak pernah membocorkan password, token, atau stack trace ke respons/log.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    const message = err.issues[0]?.message ?? 'Data yang dikirim belum benar. Periksa lagi.';
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message } });
    return;
  }
  // Body JSON rusak / terlalu besar dari express.json()
  const anyErr = err as { type?: string; status?: number } | null;
  if (anyErr?.type === 'entity.too.large') {
    res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Data yang dikirim terlalu besar.' },
    });
    return;
  }
  if (anyErr?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Data yang dikirim belum benar. Periksa lagi.' },
    });
    return;
  }
  console.error('[api] error tidak terduga:', err instanceof Error ? err.message : 'unknown');
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Terjadi kesalahan di server. Coba lagi nanti.',
    },
  });
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Halaman tidak ditemukan.' } });
}
