import { describe, expect, it } from 'vitest';
import { COMMON_PASSWORDS } from '../src/modules/auth/common-passwords';
import {
  assertPasswordPolicy,
  hashPassword,
  isCommonPassword,
  verifyPassword,
} from '../src/modules/auth/password';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  refreshCookieOptions,
  signAccessToken,
  verifyAccessToken,
} from '../src/modules/auth/tokens';

describe('password', () => {
  it('daftar password umum berisi ±1000 entri termasuk varian Indonesia', () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThanOrEqual(1000);
    expect(isCommonPassword('password123')).toBe(true);
    expect(isCommonPassword('Esteh123')).toBe(true);
    expect(isCommonPassword('kasir123')).toBe(true);
    expect(isCommonPassword('indonesia123')).toBe(true);
    expect(isCommonPassword('teh-melati-ungu-42')).toBe(false);
  });

  it('kebijakan: minimal 8, maksimal 128, tolak password umum', () => {
    expect(() => assertPasswordPolicy('abc')).toThrow('Password minimal 8 karakter.');
    expect(() => assertPasswordPolicy('x'.repeat(129))).toThrow(
      'Password maksimal 128 karakter.',
    );
    expect(() => assertPasswordPolicy('password123')).toThrow(
      'Password ini terlalu mudah ditebak. Pakai kombinasi lain.',
    );
    expect(() => assertPasswordPolicy('teh-melati-ungu-42')).not.toThrow();
  });

  it('hash argon2id dengan parameter spec (19 MiB, iterasi 2, paralel 1)', async () => {
    const hash = await hashPassword('teh-melati-ungu-42');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).toContain('m=19456,t=2,p=1');
    await expect(verifyPassword(hash, 'teh-melati-ungu-42')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'salah-password')).resolves.toBe(false);
  });
});

describe('token', () => {
  it('access token JWT HS256 berisi sub/role/shopId/tv', () => {
    const token = signAccessToken({
      id: 'user-1',
      role: 'OWNER',
      shopId: 'shop-1',
      tokenVersion: 3,
    });
    const payload = verifyAccessToken(token);
    expect(payload).toEqual({ sub: 'user-1', role: 'OWNER', shopId: 'shop-1', tv: 3 });
    const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
    expect(() => verifyAccessToken(tampered)).toThrow();
  });

  it('token opak 32 byte, hash SHA-256 hex deterministik', () => {
    const raw = generateOpaqueToken();
    expect(Buffer.from(raw, 'base64url').length).toBe(32);
    expect(hashOpaqueToken(raw)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOpaqueToken(raw)).toBe(hashOpaqueToken(raw));
    expect(hashOpaqueToken(raw)).not.toBe(raw);
  });

  it('cookie refresh: httpOnly, Secure, SameSite=Lax, Path=/auth', () => {
    const options = refreshCookieOptions();
    expect(options.httpOnly).toBe(true);
    expect(options.secure).toBe(true);
    expect(options.sameSite).toBe('lax');
    expect(options.path).toBe('/auth');
    expect(options.maxAge).toBe(30 * 24 * 60 * 60 * 1000);
  });
});
