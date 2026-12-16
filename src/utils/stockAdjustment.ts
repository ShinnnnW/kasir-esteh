export type StockAdjustmentMode = 'tambah' | 'kurangi';

export type StockAdjustmentResult =
  | {
      ok: true;
      qty: number;
      change: number;
      finalStock: number;
      reason: 'ADJUSTMENT_ADD' | 'ADJUSTMENT_SUBTRACT';
    }
  | { ok: false; message: string };

/**
 * Validasi adjustment stok dua arah. Jumlah harus bilangan bulat positif
 * (desimal, 0, dan negatif ditolak), dan pengurangan tidak boleh membuat
 * stok akhir minus.
 */
export function validateStockAdjustment(
  currentStock: number,
  mode: StockAdjustmentMode,
  qtyRaw: string | number,
): StockAdjustmentResult {
  const raw = String(qtyRaw).trim();
  if (!/^\d+$/.test(raw)) {
    return { ok: false, message: 'Jumlah harus bilangan bulat lebih dari 0.' };
  }
  const qty = Number(raw);
  if (!Number.isSafeInteger(qty) || qty <= 0) {
    return { ok: false, message: 'Jumlah harus bilangan bulat lebih dari 0.' };
  }
  if (mode === 'kurangi' && qty > currentStock) {
    return {
      ok: false,
      message: `Stok sekarang ${currentStock}, jadi pengurangan paling banyak ${currentStock}. Kurangi jumlahnya.`,
    };
  }
  const change = mode === 'tambah' ? qty : -qty;
  return {
    ok: true,
    qty,
    change,
    finalStock: currentStock + change,
    reason: mode === 'tambah' ? 'ADJUSTMENT_ADD' : 'ADJUSTMENT_SUBTRACT',
  };
}
