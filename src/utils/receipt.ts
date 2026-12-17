import type { Order } from '../types';
import { ORDER_TYPE_LABEL, PAYMENT_METHOD_LABEL } from '../types';
import { formatRupiah } from './format';
import { variantLabel } from './variant';

/** Baris-baris struk sebagai teks polos, dipakai gambar PNG, share, dan cetak. */
export function receiptLines(order: Order, shopName: string): string[] {
  const when = new Date(order.paidAt ?? order.createdAt);
  const tanggal = when.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const jam = when.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const lines: string[] = [
    shopName,
    `Order ${order.number}`,
    `${tanggal}, ${jam}`,
    ORDER_TYPE_LABEL[order.type] + (order.tableNumber ? ` · Meja ${order.tableNumber}` : ''),
    '--------------------------------',
  ];
  for (const item of order.items) {
    const level =
      item.variant && item.variantLevel ? ` (${variantLabel(item.variant, item.variantLevel)})` : '';
    lines.push(`${item.name}${level}`);
    lines.push(`  ${item.qty} x ${formatRupiah(item.price)} = ${formatRupiah(item.qty * item.price)}`);
  }
  lines.push('--------------------------------');
  lines.push(`Subtotal: ${formatRupiah(order.subtotal)}`);
  if (order.discount > 0) {
    lines.push(
      `Diskon${order.discountCode ? ` ${order.discountCode}` : ''}: -${formatRupiah(order.discount)}`,
    );
  }
  lines.push(`Total: ${formatRupiah(order.total)}`);
  lines.push(`Bayar: ${PAYMENT_METHOD_LABEL[order.paymentMethod]}`);
  if (order.paymentMethod === 'TUNAI') {
    lines.push(`Uang diterima: ${formatRupiah(order.cashReceived ?? order.total)}`);
    lines.push(`Kembalian: ${formatRupiah(order.change ?? 0)}`);
  }
  if (order.cashierName) lines.push(`Kasir: ${order.cashierName}`);
  lines.push('--------------------------------');
  lines.push('Terima kasih');
  return lines;
}

export function receiptText(order: Order, shopName: string): string {
  return receiptLines(order, shopName).join('\n');
}

/** Gambar struk PNG gaya kertas thermal, siap di-share atau diunduh. */
export async function receiptPng(order: Order, shopName: string): Promise<Blob> {
  const lines = receiptLines(order, shopName);
  const width = 576; // 80mm thermal pada 203dpi kira-kira
  const lineHeight = 34;
  const pad = 36;
  const height = pad * 2 + lines.length * lineHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#17303a';
  lines.forEach((line, i) => {
    const y = pad + i * lineHeight + 24;
    if (i === 0) {
      ctx.font = 'bold 40px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(line, width / 2, y);
    } else if (line.startsWith('Total:')) {
      ctx.font = 'bold 32px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(line, pad, y);
    } else if (line === 'Terima kasih') {
      ctx.font = '26px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(line, width / 2, y);
    } else {
      ctx.font = '26px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(line, pad, y);
    }
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Gagal membuat gambar'))), 'image/png');
  });
}
