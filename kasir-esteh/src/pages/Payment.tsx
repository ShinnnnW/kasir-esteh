import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Download, Printer, Share2 } from 'lucide-react';
import QRCode from 'qrcode';
import { makeDynamicQrisPayload, validateQrisPayload } from '../utils/qris';
import { db, peekNextOrderNumber, SETTINGS_ID, StockError } from '../db/db';
import { manualDanaProvider } from '../services/payment/payment';
import { useActiveOrder, useUi } from '../store/store';
import { ORDER_TYPE_LABEL } from '../types';
import { formatRupiah } from '../utils/format';
import { computeCash, formatCashInput, parseCashInput, quickCashAmounts } from '../utils/cash';
import { variantLabel } from '../utils/variant';
import { receiptLines, receiptPng, receiptText } from '../utils/receipt';
import { useOrderTotals } from '../components/order/OrderPanel';
import { currentCashier, notifyOrderDone } from '../sync/store';

export function PaymentModal() {
  const open = useUi((s) => s.paymentOpen);
  const setOpen = useUi((s) => s.setPaymentOpen);
  const setPage = useUi((s) => s.setPage);
  const setSuccessOrder = useUi((s) => s.setSuccessOrder);
  const setOrderDrawerOpen = useUi((s) => s.setOrderDrawerOpen);
  const toast = useUi((s) => s.toast);
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [], undefined);
  const { lines, subtotal, discount, total, appliedDiscountCode } = useOrderTotals();
  const type = useActiveOrder((s) => s.type);
  const tableNumber = useActiveOrder((s) => s.tableNumber);
  const paymentMethod = useActiveOrder((s) => s.paymentMethod);
  const clear = useActiveOrder((s) => s.clear);
  const [orderNumber, setOrderNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [dynamicQrImage, setDynamicQrImage] = useState('');
  const [cashText, setCashText] = useState('');

  useEffect(() => {
    if (open) {
      peekNextOrderNumber().then(setOrderNumber).catch(() => setOrderNumber(''));
      setCashText('');
    }
  }, [open]);

  // QR dinamis: payload QRIS statis pemilik disisipi total akhir order,
  // jadi nominal terisi otomatis di aplikasi pembeli. Berubah mengikuti
  // total (termasuk diskon) dan gugur ke gambar asli bila bukan QRIS.
  const qrisPayload = settings?.qrisPayload ?? '';
  const dynamicPayload = useMemo(
    () => (open && qrisPayload ? makeDynamicQrisPayload(qrisPayload, total) : null),
    [open, qrisPayload, total],
  );
  const merchantName = qrisPayload
    ? (validateQrisPayload(qrisPayload)?.merchantName ?? '')
    : '';

  useEffect(() => {
    let cancelled = false;
    if (!dynamicPayload) {
      setDynamicQrImage('');
      return;
    }
    QRCode.toDataURL(dynamicPayload, {
      width: 720,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setDynamicQrImage(url);
      })
      .catch(() => {
        if (!cancelled) setDynamicQrImage('');
      });
    return () => {
      cancelled = true;
    };
  }, [dynamicPayload]);

  if (!open) return null;

  const qr = settings?.danaQrImage ?? '';
  const isCash = paymentMethod === 'TUNAI';
  const cashReceived = parseCashInput(cashText);
  const cash = computeCash(total, cashReceived);
  const cashReady = isCash && cashText !== '' && cash.ok;
  const dynamicReady = Boolean(dynamicPayload && dynamicQrImage);

  const handlePaid = async () => {
    if (busy || lines.length === 0) return;
    setBusy(true);
    try {
      const order = await manualDanaProvider.confirm({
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
        cashReceived: paymentMethod === 'TUNAI' ? cashReceived : undefined,
        ...currentCashier(),
      });
      clear();
      setOpen(false);
      setOrderDrawerOpen(false);
      setSuccessOrder(order);
      toast('Pembayaran dicatat');
      notifyOrderDone();
    } catch (err) {
      if (err instanceof StockError) {
        toast(err.message, 'error');
        setOpen(false);
      } else {
        toast('Pembayaran gagal dicatat. Coba lagi, pesanan masih utuh.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto bg-es"
      role="dialog"
      aria-modal="true"
      aria-label={isCash ? 'Pembayaran tunai' : 'Pembayaran QRIS'}
    >
      <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col px-4 py-6 sm:px-6">
        <h2 className="text-xl font-semibold">{isCash ? 'Pembayaran tunai' : 'Pembayaran QRIS'}</h2>
        <p className="uang mt-1 text-sm text-tinta/65">
          Order {orderNumber || 'baru'}, {ORDER_TYPE_LABEL[type].toLowerCase()}
          {type === 'DINE_IN' && tableNumber ? `, meja ${tableNumber}` : ''}
        </p>

        {isCash ? (
          <>
            <div className="mt-6 grid flex-1 items-start gap-6 rounded-panel border border-garis bg-kertas p-5 shadow-panel sm:p-8 md:grid-cols-2">
              <div>
                <p className="text-sm text-tinta/65">Total bayar</p>
                <p className="uang text-[44px] font-bold leading-tight text-daun">
                  {formatRupiah(total)}
                </p>
                <label htmlFor="uang-diterima" className="mt-5 block text-sm font-semibold">
                  Uang diterima
                </label>
                <div className="mt-2 flex items-center gap-2 rounded-input border border-garis bg-kertas px-4 focus-within:border-daun">
                  <span className="font-semibold text-tinta/65">Rp</span>
                  <input
                    id="uang-diterima"
                    value={cashText}
                    onChange={(e) => setCashText(formatCashInput(parseCashInput(e.target.value)))}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="0"
                    aria-label="Uang diterima"
                    className="uang min-h-[56px] w-full bg-transparent text-2xl font-bold outline-none"
                  />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCashText(formatCashInput(total))}
                    className="uang min-h-[44px] rounded-full border border-daun px-4 text-sm font-semibold text-daun active:bg-es"
                  >
                    Uang pas
                  </button>
                  {quickCashAmounts(total).map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      onClick={() => setCashText(formatCashInput(amount))}
                      className="uang min-h-[44px] rounded-full border border-garis bg-kertas px-4 text-sm font-semibold active:bg-es"
                    >
                      {formatRupiah(amount)}
                    </button>
                  ))}
                </div>
                <div className="mt-6 rounded-kartu bg-es px-4 py-3" aria-live="polite">
                  {cashText === '' ? (
                    <p className="text-sm text-tinta/65">
                      Masukkan uang dari pembeli, kembalian dihitung otomatis.
                    </p>
                  ) : cash.ok ? (
                    <>
                      <p className="text-sm text-tinta/65">Kembalian</p>
                      <p className="uang text-[36px] font-bold leading-tight text-daun">
                        {formatRupiah(cash.change)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-gulamerah">Uang diterima kurang</p>
                      <p className="uang text-[36px] font-bold leading-tight text-gulamerah">
                        Kurang {formatRupiah(cash.shortage)}
                      </p>
                    </>
                  )}
                </div>
              </div>
              <div>
                <ul className="divide-y divide-garis">
                  {lines.map(({ item, product }) => (
                    <li
                      key={`${item.productId}-${item.variantLevel ?? ''}`}
                      className="flex justify-between gap-3 py-2 text-sm"
                    >
                      <span>
                        {product.name}{' '}
                        {product.variant && (
                          <span className="text-tinta/65">
                            ({variantLabel(product.variant, item.variantLevel)}){' '}
                          </span>
                        )}
                        <span className="uang text-tinta/65">x{item.qty}</span>
                      </span>
                      <span className="uang font-semibold">
                        {formatRupiah(product.price * item.qty)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 space-y-1 border-t border-garis pt-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-tinta/65">Subtotal</span>
                    <span className="uang font-semibold">{formatRupiah(subtotal)}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-gulamerah">
                      <span>Diskon{appliedDiscountCode ? ` (${appliedDiscountCode.code})` : ''}</span>
                      <span className="uang font-semibold">-{formatRupiah(discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base">
                    <span className="font-semibold">Total</span>
                    <span className="uang font-bold text-daun">{formatRupiah(total)}</span>
                  </div>
                </div>
                <p className="mt-4 text-sm text-tinta/65">
                  Terima uangnya, berikan kembalian bila ada, baru tekan Sudah dibayar.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                disabled={busy || !cashReady}
                onClick={handlePaid}
                className="min-h-[56px] flex-1 rounded-tombol bg-daun px-8 text-base font-bold text-kertas disabled:opacity-40"
              >
                {busy ? 'Mencatat pembayaran' : 'Sudah dibayar'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                className="min-h-[56px] rounded-tombol border border-garis bg-kertas px-8 font-semibold disabled:opacity-60"
              >
                Kembali
              </button>
            </div>
          </>
        ) : !qr ? (
          <div className="mt-8 rounded-panel border border-garis bg-kertas p-6 text-center shadow-panel">
            <p className="font-semibold">
              QRIS belum diunggah. Unggah di Pengaturan sebelum menerima pembayaran.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setOrderDrawerOpen(false);
                  setPage('pengaturan');
                }}
                className="min-h-[52px] rounded-tombol bg-daun px-8 font-bold text-kertas"
              >
                Ke Pengaturan
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-[52px] rounded-tombol border border-garis bg-kertas px-8 font-semibold"
              >
                Kembali
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-6 grid flex-1 items-start gap-6 rounded-panel border border-garis bg-kertas p-5 shadow-panel sm:p-8 md:grid-cols-2">
              <div className="flex flex-col items-center">
                {dynamicPayload && !dynamicQrImage ? (
                  <div className="flex aspect-square w-full max-w-[360px] items-center justify-center rounded-panel border border-garis bg-white text-sm text-tinta/65">
                    Menyiapkan QR
                  </div>
                ) : (
                  <img
                    src={dynamicReady ? dynamicQrImage : qr}
                    alt="QRIS untuk pembayaran"
                    className="w-full max-w-[360px] rounded-panel border border-garis bg-white object-contain"
                  />
                )}
                <p className="mt-3 text-center text-sm text-tinta/65">
                  {dynamicPayload
                    ? `Pembeli memindai QR ini, nominal ${formatRupiah(total)} sudah terisi otomatis.`
                    : 'Pembeli memindai QR ini, lalu mengetik total di samping.'}
                </p>
              </div>
              <div>
                <p className="text-sm text-tinta/65">Total bayar</p>
                <p className="uang text-[44px] font-bold leading-tight text-daun">
                  {formatRupiah(total)}
                </p>
                <ul className="mt-4 divide-y divide-garis">
                  {lines.map(({ item, product }) => (
                    <li
                      key={`${item.productId}-${item.variantLevel ?? ''}`}
                      className="flex justify-between gap-3 py-2 text-sm"
                    >
                      <span>
                        {product.name}{' '}
                        {product.variant && (
                          <span className="text-tinta/65">
                            ({variantLabel(product.variant, item.variantLevel)}){' '}
                          </span>
                        )}
                        <span className="uang text-tinta/65">x{item.qty}</span>
                      </span>
                      <span className="uang font-semibold">
                        {formatRupiah(product.price * item.qty)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 space-y-1 border-t border-garis pt-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-tinta/65">Subtotal</span>
                    <span className="uang font-semibold">{formatRupiah(subtotal)}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-gulamerah">
                      <span>Diskon{appliedDiscountCode ? ` (${appliedDiscountCode.code})` : ''}</span>
                      <span className="uang font-semibold">-{formatRupiah(discount)}</span>
                    </div>
                  )}
                </div>
                <p className="mt-4 text-sm text-tinta/65">
                  {dynamicPayload
                    ? `Periksa nama ${merchantName || 'toko'} dan nominal ${formatRupiah(total)} di aplikasi pembeli, cek notifikasi pembayaran, baru tekan Sudah dibayar.`
                    : 'Cek notifikasi pembayaran dulu, baru tekan Sudah dibayar.'}
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                disabled={busy}
                onClick={handlePaid}
                className="min-h-[56px] flex-1 rounded-tombol bg-daun px-8 text-base font-bold text-kertas disabled:opacity-60"
              >
                {busy ? 'Mencatat pembayaran' : 'Sudah dibayar'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                className="min-h-[56px] rounded-tombol border border-garis bg-kertas px-8 font-semibold disabled:opacity-60"
              >
                Kembali
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function SuccessModal() {
  const order = useUi((s) => s.successOrder);
  const setSuccessOrder = useUi((s) => s.setSuccessOrder);
  const setPage = useUi((s) => s.setPage);
  const toast = useUi((s) => s.toast);
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [], undefined);
  if (!order) return null;
  const shopName = settings?.shopName || 'Es Teh';
  const lines = receiptLines(order, shopName);

  const handleShare = async () => {
    try {
      const blob = await receiptPng(order, shopName);
      const file = new File([blob], `struk-${order.number.replace('#', '')}.png`, {
        type: 'image/png',
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `Struk ${order.number}` });
      } else if (navigator.share) {
        await navigator.share({ title: `Struk ${order.number}`, text: receiptText(order, shopName) });
      } else {
        toast('Share tidak tersedia di browser ini. Pakai tombol Unduh.', 'error');
      }
    } catch {
      // User membatalkan share: diam saja.
    }
  };

  const handleDownload = async () => {
    try {
      const blob = await receiptPng(order, shopName);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `struk-${order.number.replace('#', '')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      toast('Struk gagal dibuat. Coba lagi.', 'error');
    }
  };

  const handlePrint = () => {
    const w = window.open('', '_blank', 'width=420,height=640');
    if (!w) {
      toast('Cetak tidak bisa dibuka di sini. Pakai Unduh lalu cetak gambarnya.', 'error');
      return;
    }
    const esc = (t: string) =>
      t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    w.document.write(
      `<!doctype html><html><head><title>Struk ${esc(order.number)}</title>` +
        `<style>@page{size:80mm auto;margin:4mm}body{font-family:monospace;font-size:12px;white-space:pre-wrap;margin:0}</style>` +
        `</head><body>${esc(receiptText(order, shopName))}</body></html>`,
    );
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div
      className="fixed inset-0 z-[65] overflow-y-auto bg-es p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pembayaran berhasil"
    >
      <div className="mx-auto w-full max-w-sm rounded-panel border border-garis bg-kertas p-6 shadow-panel">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-daun text-kertas">
          <Check size={32} strokeWidth={1.75} />
        </div>
        <h2 className="mt-4 text-center text-xl font-semibold">Pembayaran dicatat</h2>
        <p className="uang mt-1 text-center text-sm text-tinta/65">Order {order.number} lunas</p>

        <div className="mt-5 rounded-input border border-garis bg-white p-4">
          <pre className="whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed text-tinta">
            {lines.join('\n')}
          </pre>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleShare}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-tombol border border-garis font-semibold text-daun active:bg-es"
          >
            <Share2 size={17} strokeWidth={1.75} /> Share
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-tombol border border-garis font-semibold text-daun active:bg-es"
          >
            <Download size={17} strokeWidth={1.75} /> Unduh
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-tombol border border-garis font-semibold text-daun active:bg-es"
          >
            <Printer size={17} strokeWidth={1.75} /> Cetak
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setSuccessOrder(null);
            setPage('home');
          }}
          className="mt-3 min-h-[52px] w-full rounded-tombol bg-daun px-8 font-bold text-kertas"
        >
          Order baru
        </button>
      </div>
    </div>
  );
}
