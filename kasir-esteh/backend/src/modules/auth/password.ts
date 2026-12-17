import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { COMMON_PASSWORDS } from './common-passwords.js';
import { AppError } from '../../middleware/errorHandler.js';

// Parameter argon2id sesuai spec 8.1: memory 19 MiB, iterasi 2, paralelisme 1.
const ARGON_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024, // KiB = 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

// Hash palsu untuk login email yang tidak terdaftar, supaya waktu respons
// mirip dengan password salah dan tidak membocorkan keberadaan email
// (spec 8.4). Dibuat sekali dengan parameter yang sama persis.
let dummyHashPromise: Promise<string> | null = null;
export function warmupDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(randomBytes(32).toString('base64url'));
  }
  return dummyHashPromise;
}

export async function verifyAgainstDummy(password: string): Promise<void> {
  const dummy = await warmupDummyHash();
  await verifyPassword(dummy, password);
}

/**
 * Kebijakan password (spec 8.2): 8–128 karakter, bukan password sangat umum.
 * Melempar AppError 400 dengan pesan persis tabel 11.
 */
export function assertPasswordPolicy(password: string): void {
  if (password.length < 8) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Password minimal 8 karakter.');
  }
  if (password.length > 128) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Password maksimal 128 karakter.');
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Password ini terlalu mudah ditebak. Pakai kombinasi lain.',
    );
  }
}

export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}
