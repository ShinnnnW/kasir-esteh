/**
 * Logika pembayaran tunai: nominal rupiah bulat, kembalian, tombol cepat.
 * Murni tanpa UI/DB supaya gampang diuji.
 */

/** Ambil hanya digit dari ketikan kasir, jadi bilangan bulat rupiah >= 0. */
export function parseCashInput(text: string): number {
  const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return 0;
  const value = Number(digits);
  return Number.isFinite(value) ? Math.floor(value) : 0;
}

/** Tampilan kolom uang diterima dengan pemisah ribuan, mis. 50.000. Kosong bila 0. */
export function formatCashInput(value: number): string {
  if (!value || value <= 0) return '';
  return new Intl.NumberFormat('id-ID').format(Math.floor(value));
}

export interface CashResult {
  /** Uang diterima cukup untuk membayar total. */
  ok: boolean;
  /** Kembalian ke pembeli, 0 bila uang pas atau kurang. */
  change: number;
  /** Kekurangan bila uang diterima di bawah total, 0 bila cukup. */
  shortage: number;
}

export function computeCash(total: number, received: number): CashResult {
  const t = Math.max(0, Math.floor(total));
  const r = Math.max(0, Math.floor(received));
  return {
    ok: r >= t,
    change: Math.max(0, r - t),
    shortage: Math.max(0, t - r),
  };
}

/**
 * Nominal tombol cepat di atas total: pecahan umum 5rb sampai 100rb yang
 * tidak di bawah total. Total di atas 100rb dibulatkan naik ke 50rb
 * berikutnya supaya tetap ada pilihan selain uang pas.
 */
export function quickCashAmounts(total: number): number[] {
  const t = Math.max(0, Math.floor(total));
  const denominations = [5000, 10000, 20000, 50000, 100000];
  const amounts = denominations.filter((d) => d >= t && d !== t);
  if (t > 100000) {
    const rounded = Math.ceil(t / 50000) * 50000;
    if (rounded > t) amounts.push(rounded);
    amounts.push(rounded + 50000);
  }
  return amounts;
}
