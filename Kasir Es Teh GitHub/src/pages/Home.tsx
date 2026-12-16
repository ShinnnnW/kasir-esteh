import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ListFilter, Plus, Search, Star } from 'lucide-react';
import { db, DEFAULT_SETTINGS, SETTINGS_ID } from '../db/db';
import { useActiveOrder, useUi } from '../store/store';
import type { Product } from '../types';
import { formatRupiah, formatTanggal } from '../utils/format';
import { Chip, EmptyState, ProductThumb } from '../components/common/common';
import { recommendedIds, salesByProduct, sortByBestSeller } from '../utils/bestseller';

type SortMode = 'laku' | 'nama' | 'harga' | 'stok';

const SORT_LABEL: Record<SortMode, string> = {
  laku: 'Paling laku',
  nama: 'Urut nama',
  harga: 'Harga terendah',
  stok: 'Stok terendah',
};

function ProductCard({
  product,
  threshold,
  recommended,
}: {
  product: Product;
  threshold: number;
  recommended: boolean;
}) {
  const addItem = useActiveOrder((s) => s.addItem);
  const qtyDiPesanan = useActiveOrder((s) =>
    s.items.filter((i) => i.productId === product.id).reduce((sum, i) => sum + i.qty, 0),
  );
  const toast = useUi((s) => s.toast);
  const habis = product.stock <= 0;
  const menipis = !habis && product.stock <= threshold;

  const handleAdd = () => {
    const result = addItem(product);
    if (result === 'stok-kurang') {
      toast(
        `Stok ${product.name} tinggal ${product.stock}. Kurangi jumlah atau sesuaikan stok di Pengaturan, menu Adj stock.`,
        'error',
      );
    } else if (navigator.vibrate) {
      // Tanpa notifikasi: badge qty di kartu sudah jadi penanda masuk.
      navigator.vibrate(10);
    }
  };

  return (
    <article
      className={`flex flex-col rounded-kartu border border-garis bg-kertas p-3 ${habis ? 'opacity-60' : ''}`}
    >
      <div className="relative">
        <ProductThumb product={product} className="h-28 w-full rounded-input sm:h-32" letterClassName="text-5xl" />
        {recommended && (
          <span className="absolute left-2 top-2 flex max-w-[calc(100%-3.5rem)] items-center gap-1 truncate rounded-full bg-seduhan px-2 py-1 text-[11px] font-bold leading-none text-kertas shadow-sm">
            <Star size={11} strokeWidth={2.5} className="shrink-0" fill="currentColor" />
            Rekomendasi
          </span>
        )}
        {qtyDiPesanan > 0 && (
          <span
            aria-label={`${qtyDiPesanan} di pesanan`}
            className="uang absolute right-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-daun px-1.5 text-xs font-bold text-kertas"
          >
            {qtyDiPesanan}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-start justify-between gap-2">
        <h3 className="font-semibold leading-snug">{product.name}</h3>
        <span className="uang shrink-0 font-semibold text-daun">{formatRupiah(product.price)}</span>
      </div>
      {product.description && (
        <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm text-tinta/65">{product.description}</p>
      )}
      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {habis ? (
            <span className="inline-block whitespace-nowrap rounded-full bg-gulamerah px-2.5 py-1 text-xs font-semibold text-kertas">
              Habis
            </span>
          ) : (
            <>
              <span className="uang whitespace-nowrap text-tinta/65">
                Stok {product.stock}
                {product.unit ? ` ${product.unit}` : ''}
              </span>
              {menipis && (
                <span className="inline-block whitespace-nowrap rounded-full bg-seduhan px-2.5 py-1 text-xs font-semibold text-kertas">
                  Menipis
                </span>
              )}
            </>
          )}
        </div>
        <button
          type="button"
          disabled={habis}
          aria-label={`Tambah ${product.name} ke pesanan`}
          onClick={handleAdd}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-daun text-kertas disabled:cursor-not-allowed disabled:bg-tinta/30"
        >
          <Plus size={20} strokeWidth={2} />
        </button>
      </div>
    </article>
  );
}

export default function Home() {
  const products = useLiveQuery(() => db.products.toArray(), [], undefined);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [], undefined);
  // Penjualan dari order lunas; live query membuat urutan/badge segar
  // begitu pembayaran selesai, tanpa restart aplikasi.
  const paidOrders = useLiveQuery(
    () => db.orders.where('status').equals('PAID').toArray(),
    [],
    [],
  );
  const setPage = useUi((s) => s.setPage);
  const setSettingsMenu = useUi((s) => s.setSettingsMenu);
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string>('semua');
  const [sort, setSort] = useState<SortMode>('laku');
  const [sortOpen, setSortOpen] = useState(false);
  const sales = useMemo(() => salesByProduct(paidOrders ?? []), [paidOrders]);
  const recommended = useMemo(
    () => recommendedIds(products ?? [], sales),
    [products, sales],
  );
  const shopName = settings?.shopName || DEFAULT_SETTINGS.shopName;
  const threshold = settings?.lowStockThreshold ?? DEFAULT_SETTINGS.lowStockThreshold;

  const filtered = useMemo(() => {
    let list = [...(products ?? [])];
    if (categoryId !== 'semua') list = list.filter((p) => p.categoryId === categoryId);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.description ?? '').toLowerCase().includes(q),
      );
    }
    if (sort === 'laku') list = sortByBestSeller(list, sales);
    if (sort === 'nama') list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
    if (sort === 'harga') list.sort((a, b) => a.price - b.price || a.name.localeCompare(b.name, 'id'));
    if (sort === 'stok') list.sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name, 'id'));
    return list;
  }, [products, categoryId, query, sort, sales]);

  const loading = products === undefined;
  const noProducts = !loading && (products?.length ?? 0) === 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-28 pt-5 sm:px-6 lg:pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-tinta/65">{formatTanggal(Date.now())}</p>
          <h1 className="text-[28px] font-bold leading-tight">{shopName}</h1>
        </div>
        <div className="relative flex w-full max-w-sm items-center gap-2">
          <div className="relative flex-1">
            <Search
              size={18}
              strokeWidth={1.75}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-tinta/40"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari produk"
              aria-label="Cari produk"
              className="min-h-[44px] w-full rounded-input border border-garis bg-kertas pl-10 pr-3 text-base placeholder:text-tinta/40"
            />
          </div>
          <button
            type="button"
            aria-label="Urutkan produk"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((v) => !v)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-input border border-garis bg-kertas"
          >
            <ListFilter size={20} strokeWidth={1.75} />
          </button>
          {sortOpen && (
            <div className="absolute right-0 top-[52px] z-20 w-52 rounded-panel border border-garis bg-kertas p-2 shadow-panel">
              {(Object.keys(SORT_LABEL) as SortMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setSort(mode);
                    setSortOpen(false);
                  }}
                  className={`flex min-h-[44px] w-full items-center rounded-tombol px-3 text-left text-sm font-semibold ${
                    sort === mode ? 'bg-es text-daun' : ''
                  }`}
                >
                  {SORT_LABEL[mode]}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <h2 className="mt-7 text-xl font-semibold">Pilih produk</h2>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar" role="group" aria-label="Kategori">
        <Chip active={categoryId === 'semua'} onClick={() => setCategoryId('semua')}>
          Semua
        </Chip>
        {(categories ?? []).map((cat) => (
          <Chip key={cat.id} active={categoryId === cat.id} onClick={() => setCategoryId(cat.id)}>
            {cat.name}
          </Chip>
        ))}
      </div>

      {loading ? (
        <p className="py-14 text-center text-tinta/65">Memuat produk</p>
      ) : noProducts ? (
        <EmptyState>
          <p>Belum ada produk. Buat yang pertama di Pengaturan, menu Adj stock.</p>
          <button
            type="button"
            onClick={() => {
              setSettingsMenu('adj-stock');
              setPage('pengaturan');
            }}
            className="min-h-[44px] rounded-tombol bg-daun px-5 font-semibold text-kertas"
          >
            Buka Adj stock
          </button>
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState>
          <p>
            {query.trim()
              ? `Tidak ada produk bernama '${query.trim()}'. Coba kata lain atau hapus filter kategori.`
              : 'Tidak ada produk di kategori ini. Pilih kategori lain atau buat produk baru di Pengaturan, menu Adj stock.'}
          </p>
        </EmptyState>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
          {filtered.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              threshold={threshold}
              recommended={recommended.has(product.id)}
            />
          ))}
        </div>
      )}

    </div>
  );
}
