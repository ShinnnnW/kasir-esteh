import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { CookieOptions, Response } from 'express';
import { env } from '../../config/env.js';
import type { Role } from '@prisma/client';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 menit (spec bagian 5)
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 menit (spec 8.7)
export const REFRESH_COOKIE_NAME = 'refresh_token';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  shopId: string;
  tv: number;
}

export function signAccessToken(user: {
  id: string;
  role: Role;
  shopId: string;
  tokenVersion: number;
}): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    role: user.role,
    shopId: user.shopId,
    tv: user.tokenVersion,
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  if (typeof decoded === 'string') throw new Error('payload token tidak valid');
  const { sub, role, shopId, tv } = decoded as Record<string, unknown>;
  if (
    typeof sub !== 'string' ||
    (role !== 'OWNER' && role !== 'CASHIER') ||
    typeof shopId !== 'string' ||
    typeof tv !== 'number'
  ) {
    throw new Error('payload token tidak valid');
  }
  return { sub, role, shopId, tv };
}

/** Token acak 32 byte untuk refresh & reset (spec bagian 5 dan 8.7). */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Di database hanya hash SHA-256-nya yang disimpan. */
export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function refreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SAMESITE === 'none' ? true : env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/auth',
    domain: env.COOKIE_DOMAIN,
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions());
}

export function clearRefreshCookie(res: Response): void {
  const { maxAge: _maxAge, ...options } = refreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE_NAME, options);
}
