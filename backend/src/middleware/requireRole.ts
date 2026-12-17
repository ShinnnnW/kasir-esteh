import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@prisma/client';
import { errors } from './errorHandler.js';

/** Cek peran di server pada setiap endpoint (spec 8.13). */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.authUser) {
      next(errors.unauthorized());
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      next(errors.forbiddenOwnerOnly());
      return;
    }
    next();
  };
}
