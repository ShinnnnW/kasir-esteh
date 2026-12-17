import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { errors } from './errorHandler.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';

export interface AuthUser {
  id: string;
  role: Role;
  shopId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

/**
 * Setiap request terautentikasi memeriksa tanda tangan JWT, tv harus sama
 * dengan users.token_version, dan akun harus aktif (spec bagian 5.3).
 * Karena itu access token lama langsung mati setelah ganti/reset password
 * atau akun dinonaktifkan, walau JWT-nya belum kedaluwarsa.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) throw errors.unauthorized();
    const token = header.slice('Bearer '.length).trim();
    if (!token) throw errors.unauthorized();

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw errors.unauthorized();
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, shopId: true, tokenVersion: true, isActive: true },
    });
    if (!user) throw errors.unauthorized();
    if (!user.isActive) throw errors.accountInactive();
    if (payload.tv !== user.tokenVersion) throw errors.unauthorized();
    if (payload.shopId !== user.shopId) throw errors.unauthorized();

    req.authUser = { id: user.id, role: user.role, shopId: user.shopId };
    next();
  } catch (err) {
    next(err);
  }
}
