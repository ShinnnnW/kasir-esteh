import { confirmPayment, type CheckoutInput } from '../../db/db';
import type { Order } from '../../types';

/**
 * Abstraksi pembayaran. QRIS (gambar QRIS usaha + QR dinamis) dan Tunai
 * (uang diterima + kembalian), keduanya konfirmasi manual kasir.
 * Fase 7 nanti bisa diganti provider gateway (QRIS dinamis + webhook)
 * tanpa mengubah UI lain.
 */
export interface PaymentProvider {
  readonly method: Order['paymentMethod'];
  /** Dipanggil saat kasir menekan "Sudah dibayar". */
  confirm(input: CheckoutInput): Promise<Order>;
}

export const manualDanaProvider: PaymentProvider = {
  method: 'DANA_QR',
  confirm: (input) => confirmPayment(input),
};
