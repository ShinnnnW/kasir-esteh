import type { DiscountCode } from '../types';

export type DiscountMode = 'nominal' | 'persen';

export function normalizeDiscountCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export type DiscountCodeValidation =
  | { ok: true; code: string; mode: DiscountMode; value: number }
  | { ok: false; message: string };

/** Validasi isian kode diskon dari Pengaturan. */
export function validateDiscountCodeInput(
  rawCode: string,
  mode: DiscountMode,
  rawValue: string | number,
): DiscountCodeValidation {
  const code = normalizeDiscountCode(rawCode);
  if (!/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(code)) {
    return {
      ok: false,
      message: 'Kode 3-24 karakter, huruf, angka, strip, atau garis bawah. Contoh: HEMAT10.',
    };
  }
  const value = typeof rawValue === 'number' ? rawValue : parseInt(rawValue.replace(/\D/g, ''), 10);
  if (!Number.isInteger(value) || value <= 0) {
    return { ok: false, message: 'Nilai diskon harus bilangan bulat positif.' };
  }
  if (mode === 'persen' && value > 100) {
    return { ok: false, message: 'Diskon persen paling besar 100%.' };
  }
  return { ok: true, code, mode, value };
}

/** Kode sudah dipakai kode lain? Perbandingan tidak peka huruf besar/kecil. */
export function isDiscountCodeTaken(
  codes: Pick<DiscountCode, 'id' | 'code'>[],
  rawCode: string,
  exceptId?: string,
): boolean {
  const code = normalizeDiscountCode(rawCode);
  return codes.some((c) => c.id !== exceptId && normalizeDiscountCode(c.code) === code);
}

/** Cari kode yang bisa dipakai kasir: ada dan aktif. */
export function findUsableDiscountCode<T extends Pick<DiscountCode, 'code' | 'active'>>(
  codes: T[],
  rawCode: string,
): T | null {
  const code = normalizeDiscountCode(rawCode);
  if (!code) return null;
  return codes.find((c) => c.active && normalizeDiscountCode(c.code) === code) ?? null;
}

/** Potongan rupiah dari kode, tidak melebihi subtotal. */
export function discountAmountForCode(
  subtotal: number,
  mode: DiscountMode,
  value: number,
): number {
  if (subtotal <= 0 || value <= 0) return 0;
  const raw = mode === 'persen' ? Math.floor((subtotal * Math.min(value, 100)) / 100) : value;
  return Math.min(raw, subtotal);
}
