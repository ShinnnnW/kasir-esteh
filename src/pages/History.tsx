import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, Search, X } from 'lucide-react';
import { db } from '../db/db';
import { ORDER_TYPE_LABEL, PAYMENT_METHOD_LABEL, type Order, type OrderStatus, type OrderType } from '../types';
import {
  formatRupiah,
  formatTanggalJam,
  fromDateInput,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toDateInput,
} from '../utils/format';
import { downloadText, ordersToCsv } from '../utils/csv';
import { Chip, DropdownSelect, inputClass, labelClass } from '../components/common/common';
import { orderItemName, variantLabel } from '../utils/variant';
import { useSyncStore } from '../sync/store';

type Tab = 'uang-masuk' | 'order';

function itemSummary(order: Order): string {
  return order.items.map((i) => `${orderItemName(i)} x${i.qty}`).join(', ');
}

function StatusBadge({ status }: { status: OrderStatus }) {
  return status === 'PAID' ? (
    <span className="inline-block rounded-full bg-daun px-2.5 py-1 text-xs font-semibold text-kertas">
      Lunas
    </span>
  ) : (
    <span className="inline-block rounded-full bg-tinta/15 px-2.5 py-1 text-xs font-semibold text-tinta/65">
      Dibatalkan
    </span>
  );
}

function OrderDetail({ order, onClose }: { order: Order; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-tinta/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail order ${order.number}`}
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-panel bg-kertas p-5 shadow-modal">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="uang text-xl font-semibold">Order {order.number}</h2>
            <p className="mt-1 text-sm text-tinta/65">{ORDER_TYPE_LABEL[order.type]}{order.tableNumber ? ` · Meja ${order.tableNumber}` : ''}</p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={order.status} />
            <button
              type="button"
              aria-label="Tutup detail order"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-garis"
            >
              <X size={20} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <ul className="mt-4 divide-y divide-garis">
          {order.items.map((item, idx) => (
            <li key={`${item.productId}-${idx}`} className="flex items-center justify-between gap-3 py-2.5">
              <div>
                <p className="font-semibold">{item.name}</p>
                {item.variant && (
                  <p className="text-sm text-tinta/65">
                    {variantLabel(item.variant, item.variantLevel)}
                  </p>
                )}
                <p className="uang text-sm text-tinta/65">
                  {item.qty} x {formatRupiah(item.price)}
                </p>
              </div>
              <span className="uang font-semibold">{formatRupiah(item.qty * item.price)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-3 space-y-1.5 border-t border-garis pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-tinta/65">Subtotal</span>
            <span className="uang font-semibold">{formatRupiah(order.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-tinta/65">Diskon{order.discountCode ? ` (${order.discountCode})` : ''}</span>
            <span className="uang font-semibold text-gulamerah">-{formatRupiah(order.discount)}</span>
          </div>
          <div className="flex justify-between text-base">
            <span className="font-semibold">Total</span>
            <span className="uang font-bold text-daun">{formatRupiah(order.total)}</span>
          </div>
        </div>

        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-tinta/65">Metode bayar</dt>
            <dd className="font-semibold">{PAYMENT_METHOD_LABEL[order.paymentMethod] ?? 'QRIS'}</dd>
          </div>
          {order.paymentMethod === 'TUNAI' && order.cashReceived !== undefined && (
            <div className="flex justify-between gap-3">
              <dt className="text-tinta/65">Uang diterima</dt>
              <dd className="uang font-semibold">{formatRupiah(order.cashReceived)}</dd>
            </div>
          )}
          {order.paymentMethod === 'TUNAI' && order.change !== undefined && (
            <div className="flex justify-between gap-3">
              <dt className="text-tinta/65">Kembalian</dt>
              <dd className="uang font-semibold">{formatRupiah(order.change)}</dd>
            </div>
          )}
          {order.cashierName && (
            <div className="flex justify-between gap-3">
              <dt className="text-tinta/65">Kasir</dt>
              <dd className="font-semibold">{order.cashierName}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-tinta/65">Dibuat</dt>
            <dd className="uang">{formatTanggalJam(order.createdAt)}</dd>
          </div>
          {order.paidAt && (
            <div className="flex justify-between gap-3">
              <dt className="text-tinta/65">Dibayar</dt>
              <dd className="uang">{formatTanggalJam(order.paidAt)}</dd>
            </div>
          )}
          {order.cancelledAt && (
            <div className="flex justify-between gap-3">
              <dt className="text-tinta/65">Dibatalkan</dt>
              <dd className="uang">{formatTanggalJam(order.cancelledAt)}</dd>
            </div>
          )}
        </dl>
      </div>
    </div>
  );
}

export default function History() {
  const isCashier = useSyncStore((s) => s.user?.role === 'CASHIER');
  const [tab, setTab] = useState<Tab>('uang-masuk');
  useEffect(() => {
    if (isCashier) setTab('order');
  }, [isCashier]);
  const orders = useLiveQuery(
    () => db.orders.orderBy('createdAt').reverse().toArray(),
    [],
    undefined,
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | OrderStatus>('semua');
  const [typeFilter, setTypeFilter] = useState<'semua' | OrderType>('semua');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<Order | null>(null);

  const all = orders ?? [];
  const paid = useMemo(() => all.filter((o) => o.status === 'PAID'), [all]);

  const summary = useMemo(() => {
    const now = new Date();
    const dayFrom = startOfDay(now);
    const weekFrom = startOfWeek(now);
    const monthFrom = startOfMonth(now);
    const sum = (fromTs: number) =>
      paid.filter((o) => (o.paidAt ?? o.createdAt) >= fromTs).reduce((s, o) => s + o.total, 0);
    return {
      today: sum(dayFrom),
      week: sum(weekFrom),
      month: sum(monthFrom),
      todayCount: paid.filter((o) => (o.paidAt ?? o.createdAt) >= dayFrom).length,
    };
  }, [paid]);

  const inRange = (o: Order) => {
    const ts = o.paidAt ?? o.createdAt;
    const fromTs = fromDateInput(from);
    const toTs = fromDateInput(to, true);
    if (fromTs !== undefined && ts < fromTs) return false;
    if (toTs !== undefined && ts > toTs) return false;
    return true;
  };

  const uangMasuk = paid.filter(inRange);
  const orderList = all.filter((o) => {
    if (!inRange(o)) return false;
    if (statusFilter !== 'semua' && o.status !== statusFilter) return false;
    if (typeFilter !== 'semua' && o.type !== typeFilter) return false;
    const q = search.trim().toLowerCase();
    if (q) {
      const inNumber = o.number.toLowerCase().includes(q) || o.number.replace('#', '').includes(q);
      const inItems = o.items.some((i) => i.name.toLowerCase().includes(q));
      if (!inNumber && !inItems) return false;
    }
    return true;
  });

  const exportCsv = () => {
    const stamp = toDateInput(Date.now());
    downloadText(`uang-masuk-${stamp}.csv`, ordersToCsv(uangMasuk), 'text/csv');
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:px-6 lg:pb-10">
      <h1 className="text-[28px] font-bold leading-tight">Riwayat</h1>

      <div className="mt-4 flex gap-2" role="tablist" aria-label="Riwayat">
        {!isCashier && (
          <Chip active={tab === 'uang-masuk'} onClick={() => setTab('uang-masuk')}>
            Uang masuk
          </Chip>
        )}
        <Chip active={tab === 'order'} onClick={() => setTab('order')}>
          Order
        </Chip>
      </div>

      {tab === 'uang-masuk' && !isCashier && (
        <>
          <section className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Ringkasan uang masuk">
            {[
              { label: 'Hari ini', value: summary.today },
              { label: 'Minggu ini', value: summary.week },
              { label: 'Bulan ini', value: summary.month },
            ].map((s) => (
              <div key={s.label} className="rounded-kartu border border-garis bg-kertas p-4">
                <p className="text-sm text-tinta/65">{s.label}</p>
                <p className="uang mt-1 text-xl font-bold text-daun">{formatRupiah(s.value)}</p>
              </div>
            ))}
            <div className="rounded-kartu border border-garis bg-kertas p-4">
              <p className="text-sm text-tinta/65">Transaksi hari ini</p>
              <p className="uang mt-1 text-xl font-bold">{summary.todayCount}</p>
            </div>
          </section>

          <div className="mt-5 flex flex-wrap items-end gap-3">
            <div>
              <label className={labelClass} htmlFor="uang-dari">
                Dari tanggal
              </label>
              <input
                id="uang-dari"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className={`${inputClass} uang w-auto`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="uang-sampai">
                Sampai tanggal
              </label>
              <input
                id="uang-sampai"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className={`${inputClass} uang w-auto`}
              />
            </div>
            {(from || to) && (
              <button
                type="button"
                onClick={() => {
                  setFrom('');
                  setTo('');
                }}
                className="min-h-[44px] rounded-tombol border border-garis bg-kertas px-4 font-semibold"
              >
                Hapus filter
              </button>
            )}
            <button
              type="button"
              onClick={exportCsv}
              disabled={uangMasuk.length === 0}
              className="ml-auto flex min-h-[44px] items-center gap-2 rounded-tombol bg-daun px-4 font-semibold text-kertas disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={18} strokeWidth={1.75} />
              Ekspor CSV
            </button>
          </div>

          <section className="mt-4 overflow-x-auto rounded-panel border border-garis bg-kertas">
            {orders === undefined ? (
              <p className="px-5 py-10 text-center text-tinta/65">Memuat riwayat</p>
            ) : uangMasuk.length === 0 ? (
              <p className="px-5 py-10 text-center text-tinta/65">
                Belum ada uang masuk di rentang ini.
              </p>
            ) : (
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-garis text-tinta/65">
                    <th className="px-5 py-3 font-semibold">Tanggal</th>
                    <th className="px-3 py-3 font-semibold">Nomor order</th>
                    <th className="px-3 py-3 font-semibold">Item</th>
                    <th className="px-5 py-3 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-garis">
                  {uangMasuk.map((o) => (
                    <tr key={o.id} className="cursor-pointer hover:bg-es" onClick={() => setDetail(o)}>
                      <td className="uang whitespace-nowrap px-5 py-3">
                        {formatTanggalJam(o.paidAt ?? o.createdAt)}
                      </td>
                      <td className="uang whitespace-nowrap px-3 py-3 font-semibold">{o.number}</td>
                      <td className="px-3 py-3 text-tinta/65">{itemSummary(o)}</td>
                      <td className="uang whitespace-nowrap px-5 py-3 text-right font-bold text-daun">
                        {formatRupiah(o.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}

      {tab === 'order' && (
        <>
          <div className="mt-5 flex flex-wrap items-end gap-3">
            <div className="relative min-w-[220px] flex-1">
              <label className={labelClass} htmlFor="order-cari">
                Cari order
              </label>
              <Search
                size={18}
                strokeWidth={1.75}
                className="pointer-events-none absolute bottom-3 left-3 text-tinta/40"
              />
              <input
                id="order-cari"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nomor order atau nama produk"
                className={`${inputClass} pl-10`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="order-status">
                Status
              </label>
              <DropdownSelect
                ariaLabel="Status"
                value={statusFilter}
                onChange={(value) => setStatusFilter(value as 'semua' | OrderStatus)}
                options={[
                  { value: 'semua', label: 'Semua status' },
                  { value: 'PAID', label: 'Lunas' },
                  { value: 'CANCELLED', label: 'Dibatalkan' },
                ]}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="order-tipe">
                Tipe
              </label>
              <DropdownSelect
                ariaLabel="Tipe"
                value={typeFilter}
                onChange={(value) => setTypeFilter(value as 'semua' | OrderType)}
                options={[
                  { value: 'semua', label: 'Semua tipe' },
                  { value: 'DINE_IN', label: 'Makan di tempat' },
                  { value: 'TAKE_AWAY', label: 'Bawa pulang' },
                  { value: 'DELIVERY', label: 'Antar' },
                ]}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="order-dari">
                Dari tanggal
              </label>
              <input
                id="order-dari"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className={`${inputClass} uang w-auto`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="order-sampai">
                Sampai tanggal
              </label>
              <input
                id="order-sampai"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className={`${inputClass} uang w-auto`}
              />
            </div>
          </div>

          <section className="mt-4 overflow-x-auto rounded-panel border border-garis bg-kertas">
            {orders === undefined ? (
              <p className="px-5 py-10 text-center text-tinta/65">Memuat riwayat</p>
            ) : orderList.length === 0 ? (
              <p className="px-5 py-10 text-center text-tinta/65">
                Belum ada order yang cocok. Coba ubah filter atau kata pencarian.
              </p>
            ) : (
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-garis text-tinta/65">
                    <th className="px-5 py-3 font-semibold">Nomor order</th>
                    <th className="px-3 py-3 font-semibold">Tipe</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-3 py-3 text-right font-semibold">Item</th>
                    <th className="px-3 py-3 text-right font-semibold">Total</th>
                    <th className="px-5 py-3 font-semibold">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-garis">
                  {orderList.map((o) => (
                    <tr key={o.id} className="cursor-pointer hover:bg-es" onClick={() => setDetail(o)}>
                      <td className="uang whitespace-nowrap px-5 py-3 font-semibold">{o.number}</td>
                      <td className="whitespace-nowrap px-3 py-3">{ORDER_TYPE_LABEL[o.type]}{o.tableNumber ? ` · Meja ${o.tableNumber}` : ''}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge status={o.status} />
                      </td>
                      <td className="uang px-3 py-3 text-right">
                        {o.items.reduce((s, i) => s + i.qty, 0)}
                      </td>
                      <td className="uang whitespace-nowrap px-3 py-3 text-right font-bold">
                        {formatRupiah(o.total)}
                      </td>
                      <td className="uang whitespace-nowrap px-5 py-3 text-tinta/65">
                        {formatTanggalJam(o.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}

      {detail && <OrderDetail order={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
