import type { Order } from '../types';
import { ORDER_TYPE_LABEL, PAYMENT_METHOD_LABEL } from '../types';
import { orderItemName } from './variant';

function esc(value: string | number): string {
  const s = String(value);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ordersToCsv(orders: Order[]): string {
  const header = ['Nomor order', 'Tanggal', 'Jam', 'Tipe', 'Status', 'Kasir', 'Item', 'Subtotal', 'Diskon', 'Total', 'Metode bayar', 'Uang diterima', 'Kembalian'];
  const rows = orders.map((o) => {
    const d = new Date(o.paidAt ?? o.createdAt);
    const tanggal = d.toLocaleDateString('id-ID');
    const jam = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const items = o.items.map((i) => `${orderItemName(i)} x${i.qty}`).join('; ');
    return [
      o.number,
      tanggal,
      jam,
      ORDER_TYPE_LABEL[o.type] + (o.tableNumber ? ` · Meja ${o.tableNumber}` : ''),
      o.status === 'PAID' ? 'Lunas' : 'Dibatalkan',
      o.cashierName ?? '',
      items,
      o.subtotal,
      o.discount,
      o.total,
      PAYMENT_METHOD_LABEL[o.paymentMethod] ?? 'QRIS',
      o.cashReceived ?? '',
      o.change ?? '',
    ]
      .map(esc)
      .join(',');
  });
  return [header.join(','), ...rows].join('\n');
}

export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
