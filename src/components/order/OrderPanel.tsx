import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronDown, Minus, Percent, Plus, Trash2, X } from 'lucide-react';
import { cancelOrder, db } from '../../db/db';
import { useActiveOrder, useUi } from '../../store/store';
import { discountAmountForCode, findUsableDiscountCode } from '../../utils/discountCode';
import { ORDER_TYPE_LABEL, type OrderType } from '../../types';
import {
  defaultVariantLevel,
  VARIANT_OPTIONS,
  VARIANT_TITLE,
} from '../../utils/variant';
import { formatRupiah } from '../../utils/format';
import { ProductThumb } from '../common/common';
import { currentCashier, notifyOrderDone } from '../../sync/store';

const ORDER_TYPES: OrderType[] = ['DINE_IN', 'TAKE_AWAY', 'DELIVERY'];

export function useOrderTotals() {
  const items = useActiveOrder((s) => s.items);
  const appliedDiscountCode = useActiveOrder((s) => s.appliedDiscountCode);
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const byId = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const lines = items
    .map((item) => ({ item, product: byId.get(item.productId) }))
    .filter((l): l is { item: (typeof items)[number]; product: NonNullable<(typeof l)['product']> } => Boolean(l.product));
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.item.qty, 0);
  const discount = appliedDiscountCode
    ? discountAmountForCode(subtotal, appliedDiscountCode.mode, appliedDiscountCode.value)
    : 0;
  const total = subtotal - discount;
  const itemCount = lines.reduce((sum, l) => sum + l.item.qty, 0);
  return { lines, subtotal, discount, total, itemCount, appliedDiscountCode };
}

export default function OrderPanel({ onClose }: { onClose?: () => void }) {
  const { lines, subtotal, discount, total, itemCount, appliedDiscountCode } = useOrderTotals();
  const type = useActiveOrder((s) => s.type);
  const setType = useActiveOrder((s) => s.setType);
  const tableNumber = useActiveOrder((s) => s.tableNumber);
  const setTableNumber = useActiveOrder((s) => s.setTableNumber);
  const setQty = useActiveOrder((s) => s.setQty);
  const setVariantLevel = useActiveOrder((s) => s.setVariantLevel);
  const removeItem = useActiveOrder((s) => s.removeItem);
  const applyDiscountCode = useActiveOrder((s) => s.applyDiscountCode);
  const removeDiscountCode = useActiveOrder((s) => s.removeDiscountCode);
  const paymentMethod = useActiveOrder((s) => s.paymentMethod);
  const setPaymentMethod = useActiveOrder((s) => s.setPaymentMethod);
  const clear = useActiveOrder((s) => s.clear);
  const toast = useUi((s) => s.toast);
  const askConfirm = useUi((s) => s.askConfirm);
  const setPaymentOpen = useUi((s) => s.setPaymentOpen);
  const setOrderDrawerOpen = useUi((s) => s.setOrderDrawerOpen);
  const [codeText, setCodeText] = useState('');
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);

  const hasItems = lines.length > 0;

  const changeQty = (
    productId: string,
    level: string | undefined,
    name: string,
    qty: number,
    stock: number,
  ) => {
    const result = setQty(productId, level, qty, stock);
    if (result === 'stok-kurang') {
      toast(
        `Stok ${name} tinggal ${stock}. Kurangi jumlah atau sesuaikan stok di Pengaturan, menu Adj stock.`,
        'error',
      );
    }
  };

  const changeLevel = (
    productId: string,
    fromLevel: string,
    toLevel: string,
    name: string,
    stock: number,
  ) => {
    const result = setVariantLevel(productId, fromLevel, toLevel, stock);
    if (result === 'stok-kurang') {
      toast(
        `Stok ${name} tinggal ${stock}. Kurangi jumlah atau sesuaikan stok di Pengaturan, menu Adj stock.`,
        'error',
      );
    }
  };

  const handleBatal = () => {
    askConfirm({
      title: 'Batalkan pesanan ini?',
      message: 'Pesanan dikosongkan dan tercatat sebagai order dibatalkan. Stok tidak berubah.',
      confirmLabel: 'Batalkan pesanan',
      danger: true,
      onConfirm: async () => {
        await cancelOrder({
          type,
          tableNumber: tableNumber ?? undefined,
          items: lines.map((l) => ({
            productId: l.product.id,
            qty: l.item.qty,
            variantLevel: l.item.variantLevel,
          })),
          discount,
          discountCode: appliedDiscountCode?.code,
          paymentMethod,
          ...currentCashier(),
        });
        clear();
        setCodeText('');
        setCodeOpen(false);
        setCodeError('');
        setOrderDrawerOpen(false);
        toast('Pesanan dibatalkan');
        notifyOrderDone();
      },
    });
  };

  const handleApplyCode = async () => {
    const raw = codeText.trim();
    if (!raw || codeBusy) return;
    setCodeBusy(true);
    try {
      const codes = await db.discountCodes.toArray();
      const found = findUsableDiscountCode(codes, raw);
      if (!found) {
        setCodeError('Kode diskon tidak ditemukan atau sudah tidak aktif.');
        return;
      }
      applyDiscountCode({ code: found.code, mode: found.mode, value: found.value });
      setCodeError('');
      setCodeOpen(false);
      setCodeText('');
      toast(`Kode ${found.code} dipakai`);
    } catch {
      setCodeError('Kode diskon tidak ditemukan atau sudah tidak aktif.');
    } finally {
      setCodeBusy(false);
    }
  };

  const handleRemoveCode = () => {
    removeDiscountCode();
    setCodeError('');
    setCodeText('');
  };

  return (
    // min-h-0 + flex-1: panel menyusut mengikuti tinggi sheet/panel induk
    // yang dibatasi viewport, daftar item yang scroll, footer tetap terlihat.
    <div className="flex min-h-0 flex-1 flex-col bg-kertas">
      <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-4">
        <h2 className="text-lg font-semibold">Pesanan</h2>
        {onClose && (
          <button
            type="button"
            aria-label="Tutup pesanan"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-garis active:bg-es"
          >
            <X size={19} strokeWidth={1.75} />
          </button>
        )}
      </div>

      <div className="shrink-0 px-5 pb-3">
        <div className="grid grid-cols-3 gap-1 rounded-full bg-es p-1" role="group" aria-label="Tipe pesanan">
          {ORDER_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(t)}
              className={`min-h-[38px] rounded-full px-1 text-[13px] font-semibold leading-tight ${
                type === t ? 'bg-daun text-kertas shadow-sm' : 'text-tinta/70 active:bg-kertas'
              }`}
            >
              {ORDER_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        {type === 'DINE_IN' && (
          <div className="mt-3">
            <p className="mb-1.5 text-[13px] font-semibold text-tinta/70">Nomor meja</p>
            <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Nomor meja">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={tableNumber === n}
                  onClick={() => setTableNumber(tableNumber === n ? null : n)}
                  className={`min-h-[38px] rounded-full border text-sm font-semibold ${
                    tableNumber === n
                      ? 'border-daun bg-daun text-kertas'
                      : 'border-garis bg-kertas text-tinta/70 active:bg-es'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-5 [-webkit-overflow-scrolling:touch]">
        {!hasItems ? (
          <p className="py-10 text-center text-sm text-tinta/65">
            Belum ada pesanan. Ketuk + pada produk untuk mulai.
          </p>
        ) : (
          <ul className="divide-y divide-garis/70">
            {lines.map(({ item, product }) => {
              const isNew = Date.now() - item.addedAt < 700;
              const level = product.variant
                ? (item.variantLevel ?? defaultVariantLevel(product.variant))
                : undefined;
              return (
                <li
                  key={`${item.productId}-${level ?? ''}`}
                  className={`py-2 ${isNew ? 'baris-baru' : ''}`}
                >
                  <div className="flex items-center gap-3">
                  <ProductThumb
                    product={product}
                    className="h-11 w-11 shrink-0 rounded-input"
                    letterClassName="text-base"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <p className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight">
                        {product.name}
                      </p>
                      <button
                        type="button"
                        aria-label={`Hapus ${product.name} dari pesanan`}
                        onClick={() => removeItem(product.id, level)}
                        className="-mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gulamerah/70 active:bg-es"
                      >
                        <Trash2 size={15} strokeWidth={1.75} />
                      </button>
                    </div>
                    <p className="uang text-[13px] leading-tight text-tinta/60">
                      {formatRupiah(product.price)}
                      {product.unit ? ` / ${product.unit}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="uang text-[15px] font-semibold leading-tight">
                      {formatRupiah(product.price * item.qty)}
                    </span>
                    <div className="flex items-center overflow-hidden rounded-full border border-garis bg-kertas">
                      <button
                        type="button"
                        aria-label={`Kurangi ${product.name}`}
                        onClick={() => changeQty(product.id, level, product.name, item.qty - 1, product.stock)}
                        className="flex h-9 w-9 items-center justify-center active:bg-es"
                      >
                        <Minus size={16} strokeWidth={1.75} />
                      </button>
                      <span key={item.qty} className="qty-naik uang w-7 text-center text-sm font-semibold">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Tambah ${product.name}`}
                        onClick={() => changeQty(product.id, level, product.name, item.qty + 1, product.stock)}
                        className="flex h-9 w-9 items-center justify-center active:bg-es"
                      >
                        <Plus size={16} strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                  </div>
                  {product.variant && level && (
                    <div
                      className="mt-1.5 flex items-center gap-1.5 pl-[56px]"
                      role="group"
                      aria-label={`${VARIANT_TITLE[product.variant]} ${product.name}`}
                    >
                      <span className="shrink-0 text-[11px] font-semibold text-tinta/55">
                        {VARIANT_TITLE[product.variant]}
                      </span>
                      <div className="grid flex-1 grid-cols-4 gap-1">
                        {VARIANT_OPTIONS[product.variant].map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={level === opt.value}
                            onClick={() =>
                              changeLevel(product.id, level, opt.value, product.name, product.stock)
                            }
                            className={`min-h-[30px] truncate rounded-full border px-1 text-[11px] font-semibold leading-tight ${
                              level === opt.value
                                ? 'border-daun bg-daun text-kertas'
                                : 'border-garis text-tinta/65 active:bg-es'
                            }`}
                          >
                            {opt.short}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {hasItems && (
        <div className="shrink-0 border-t border-garis bg-kertas px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-10px_24px_-18px_rgba(23,48,58,0.45)]">
          <div className="rounded-kartu bg-es px-4 py-2.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 text-tinta/65">Item ({itemCount})</span>
                {!appliedDiscountCode && !codeOpen && (
                  <button
                    type="button"
                    onClick={() => { setCodeOpen(true); setCodeError(''); }}
                    className="-my-2 flex min-h-[36px] items-center gap-0.5 px-1 text-xs font-semibold text-daun active:opacity-70"
                  >
                    <Percent size={12} strokeWidth={2} />
                    Punya kode diskon?
                  </button>
                )}
                {appliedDiscountCode && (
                  <span className="-my-2 flex items-center">
                    <span className="uang flex min-h-[36px] items-center px-1 text-xs font-semibold text-gulamerah">
                      Diskon {appliedDiscountCode.code} -{formatRupiah(discount)}
                    </span>
                    <button
                      type="button"
                      aria-label="Lepas kode diskon"
                      onClick={handleRemoveCode}
                      className="flex h-9 w-7 items-center justify-center rounded-full text-gulamerah/70 active:bg-kertas"
                    >
                      <X size={13} strokeWidth={2} />
                    </button>
                  </span>
                )}
              </span>
              <span className="uang shrink-0 font-semibold">{formatRupiah(subtotal)}</span>
            </div>

            {codeOpen && !appliedDiscountCode && (
              <div className="mt-1">
                <div className="flex items-center gap-1.5">
                  <input
                    value={codeText}
                    onChange={(e) => { setCodeText(e.target.value.toUpperCase()); setCodeError(''); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') void handleApplyCode(); }}
                    placeholder="Kode diskon"
                    aria-label="Kode diskon"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    className="min-h-[36px] min-w-0 flex-1 rounded-input border border-garis bg-kertas px-2.5 text-[13px] font-semibold uppercase tracking-wide"
                  />
                  <button
                    type="button"
                    onClick={() => void handleApplyCode()}
                    disabled={codeBusy || !codeText.trim()}
                    className="min-h-[36px] shrink-0 rounded-input bg-daun px-3.5 text-[13px] font-bold text-kertas disabled:opacity-40"
                  >
                    Pakai
                  </button>
                  <button
                    type="button"
                    aria-label="Tutup kode diskon"
                    onClick={() => { setCodeOpen(false); setCodeError(''); }}
                    className="flex h-9 w-8 shrink-0 items-center justify-center rounded-full text-tinta/60 active:bg-kertas"
                  >
                    <ChevronDown size={15} strokeWidth={1.75} />
                  </button>
                </div>
                {codeError && (
                  <p className="mt-1 text-xs font-semibold text-gulamerah">{codeError}</p>
                )}
              </div>
            )}

            <div className="mt-1.5 flex items-baseline justify-between border-t border-dashed border-daun/30 pt-2">
              <span className="font-semibold">Total</span>
              <span className="uang text-xl font-bold text-daun">{formatRupiah(total)}</span>
            </div>
          </div>

          <p className="mb-2 mt-3 text-sm font-semibold">Pembayaran</p>
          <div className="grid grid-cols-3 gap-1 rounded-tombol bg-es p-1" role="group" aria-label="Metode pembayaran">
            <button
              type="button"
              aria-pressed={paymentMethod === 'DANA_QR'}
              onClick={() => setPaymentMethod('DANA_QR')}
              className={`flex min-h-[44px] items-center justify-center rounded-input text-sm font-semibold ${
                paymentMethod === 'DANA_QR'
                  ? 'bg-daun text-kertas shadow-sm'
                  : 'text-tinta/70 active:bg-kertas'
              }`}
            >
              QRIS
            </button>
            <button
              type="button"
              aria-pressed={paymentMethod === 'TUNAI'}
              onClick={() => setPaymentMethod('TUNAI')}
              className={`flex min-h-[44px] items-center justify-center rounded-input text-sm font-semibold ${
                paymentMethod === 'TUNAI'
                  ? 'bg-daun text-kertas shadow-sm'
                  : 'text-tinta/70 active:bg-kertas'
              }`}
            >
              Tunai
            </button>
            <button
              type="button"
              disabled
              className="flex min-h-[44px] cursor-not-allowed flex-col items-center justify-center rounded-input text-[13px] font-semibold leading-tight text-tinta/40"
            >
              E-Wallet lain
              <span className="text-[10px] font-normal">Segera</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPaymentOpen(true)}
            className="uang mt-3 min-h-[52px] w-full rounded-tombol bg-daun px-4 text-base font-bold text-kertas active:opacity-90"
          >
            Bayar {formatRupiah(total)}
          </button>
          <button
            type="button"
            onClick={handleBatal}
            className="mt-1 min-h-[40px] w-full rounded-tombol px-4 text-sm font-semibold text-gulamerah active:bg-es"
          >
            Batal
          </button>
        </div>
      )}
    </div>
  );
}
