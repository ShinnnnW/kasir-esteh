import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ImagePlus, Minus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { adjustStock, db } from '../db/db';
import {
  validateStockAdjustment,
  type StockAdjustmentMode,
} from '../utils/stockAdjustment';
import { useActiveOrder, useUi } from '../store/store';
import { DRINK_COLORS, type Product, type VariantKind } from '../types';
import { defaultVariantForCategory } from '../utils/variant';
import { formatRupiah, uid } from '../utils/format';
import { compressImage } from '../utils/image';
import { Chip, DropdownSelect, FilePickArea, inputClass, labelClass, ProductThumb } from '../components/common/common';

type Tab = 'adj' | 'baru';

interface ProductForm {
  name: string;
  price: string;
  stock: string;
  categoryId: string;
  newCategory: string;
  description: string;
  /** '' = tidak ada pilihan tambahan. */
  variant: '' | VariantKind;
  unit: string;
  color: string;
  imageData?: string;
}

const EMPTY_FORM: ProductForm = {
  name: '',
  price: '',
  stock: '0',
  categoryId: '',
  newCategory: '',
  description: '',
  variant: '',
  unit: 'gelas',
  color: DRINK_COLORS[0].hex,
  imageData: undefined,
};

export default function AdjStock() {
  const [tab, setTab] = useState<Tab>('adj');
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const toast = useUi((s) => s.toast);
  const askConfirm = useUi((s) => s.askConfirm);
  const removeFromOrder = useActiveOrder((s) => s.removeItem);

  // Adj stock: tambah dan kurangi stok produk yang ada
  const [adjQuery, setAdjQuery] = useState('');
  const [adjId, setAdjId] = useState('');
  const [adjQty, setAdjQty] = useState('');
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjMode, setAdjMode] = useState<StockAdjustmentMode>('tambah');

  // Form produk baru / edit
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [editing, setEditing] = useState<Product | null>(null);
  const [formError, setFormError] = useState('');

  const handleListPhoto = async (file: File | undefined, target: Product) => {
    if (!file) return;
    try {
      const data = await compressImage(file, 200);
      await db.products.update(target.id, { imageData: data, updatedAt: Date.now() });
      toast(`Foto ${target.name} disimpan`);
    } catch {
      toast('Foto tidak bisa dibaca. Coba foto lain.', 'error');
    }
  };

  const sortedProducts = useMemo(
    () => [...(products ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [products],
  );
  const adjMatches = sortedProducts.filter((p) =>
    p.name.toLowerCase().includes(adjQuery.trim().toLowerCase()),
  );
  const adjProduct = sortedProducts.find((p) => p.id === adjId);

  const adjPreview = adjProduct
    ? validateStockAdjustment(adjProduct.stock, adjMode, adjQty || '0')
    : null;
  const adjQtyFilled = adjQty.trim() !== '';
  const adjError =
    adjProduct && adjQtyFilled && adjPreview && !adjPreview.ok ? adjPreview.message : '';

  const handleAdjust = async () => {
    if (!adjProduct) {
      toast('Pilih produk dulu, lalu isi jumlahnya.', 'error');
      return;
    }
    const check = validateStockAdjustment(adjProduct.stock, adjMode, adjQty);
    if (!check.ok) {
      toast(check.message, 'error');
      return;
    }
    try {
      const result = await adjustStock(adjProduct.id, adjMode, adjQty);
      toast(
        adjMode === 'tambah'
          ? `Stok ${adjProduct.name} bertambah ${result.qty} menjadi ${result.finalStock}`
          : `Stok ${adjProduct.name} berkurang ${result.qty} menjadi ${result.finalStock}`,
      );
      setAdjQty('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Stok tidak bisa diubah. Coba lagi.', 'error');
    }
  };

  const startEdit = (product: Product) => {
    setEditing(product);
    setForm({
      name: product.name,
      price: String(product.price),
      stock: String(product.stock),
      categoryId: product.categoryId ?? '',
      newCategory: '',
      description: product.description ?? '',
      variant:
        product.variant ??
        defaultVariantForCategory(
          (categories ?? []).find((c) => c.id === product.categoryId)?.name,
        ) ??
        '',
      unit: product.unit ?? 'gelas',
      color: product.color,
      imageData: product.imageData,
    });
    setFormError('');
    setTab('baru');
  };

  const cancelEdit = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
  };

  const handlePhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = await compressImage(file, 200);
      setForm((f) => ({ ...f, imageData: data }));
    } catch {
      toast('Foto tidak bisa dibaca. Coba foto lain.', 'error');
    }
  };

  const handleSaveProduct = async () => {
    const name = form.name.trim();
    const price = parseInt(form.price.replace(/\D/g, ''), 10);
    const stock = parseInt(form.stock, 10);

    if (!name) {
      setFormError('Nama produk wajib diisi.');
      return;
    }
    const duplicate = sortedProducts.some(
      (p) => p.name.trim().toLowerCase() === name.toLowerCase() && p.id !== editing?.id,
    );
    if (duplicate) {
      setFormError('Nama sudah dipakai. Pakai nama lain, misalnya tambahkan ukuran.');
      return;
    }
    if (Number.isNaN(price) || price <= 0) {
      setFormError('Harga harus lebih dari 0.');
      return;
    }
    if (Number.isNaN(stock) || stock < 0) {
      setFormError('Stok tidak boleh negatif.');
      return;
    }
    setFormError('');

    const now = Date.now();
    await db.transaction('rw', db.products, db.categories, db.stockLogs, async () => {
      let categoryId = form.categoryId || undefined;
      const newCatName = form.newCategory.trim();
      if (newCatName) {
        const existingCat = (categories ?? []).find(
          (c) => c.name.trim().toLowerCase() === newCatName.toLowerCase(),
        );
        if (existingCat) {
          categoryId = existingCat.id;
        } else {
          categoryId = uid();
          await db.categories.add({ id: categoryId, name: newCatName, updatedAt: now });
        }
      }

      if (editing) {
        await db.products.update(editing.id, {
          name,
          price,
          stock,
          categoryId,
          description: form.description.trim().slice(0, 60) || undefined,
          variant: form.variant || undefined,
          unit: form.unit.trim() || undefined,
          color: form.color,
          imageData: form.imageData,
          updatedAt: now,
        });
      } else {
        const id = uid();
        await db.products.add({
          id,
          name,
          price,
          stock,
          categoryId,
          description: form.description.trim().slice(0, 60) || undefined,
          variant: form.variant || undefined,
          unit: form.unit.trim() || undefined,
          color: form.color,
          imageData: form.imageData,
          createdAt: now,
          updatedAt: now,
        });
        await db.stockLogs.add({
          id: uid(),
          productId: id,
          change: stock,
          reason: 'NEW_PRODUCT',
          createdAt: now,
        });
      }
    });

    toast(editing ? `${name} disimpan` : `${name} dibuat dan muncul di Home`);
    cancelEdit();
  };

  const handleDelete = (product: Product) => {
    askConfirm({
      title: `Hapus ${product.name}?`,
      message: 'Produk ini hilang dari Home. Riwayat order lama tetap aman.',
      confirmLabel: 'Hapus produk',
      danger: true,
      onConfirm: async () => {
        await db.products.delete(product.id);
        removeFromOrder(product.id);
        if (editing?.id === product.id) cancelEdit();
        toast(`${product.name} dihapus`);
      },
    });
  };

  return (
    <div>
      <p className="mt-2 text-sm text-tinta/65">
        Tambah atau kurangi stok produk yang ada, buat produk baru, dan edit
        produk. Perubahan stok tercatat di riwayat stok perangkat ini.
      </p>
      <div className="mt-4 flex gap-2" role="tablist" aria-label="Adj stock">
        <Chip active={tab === 'adj'} onClick={() => setTab('adj')}>
          Ubah stok
        </Chip>
        <Chip active={tab === 'baru'} onClick={() => setTab('baru')}>
          {editing ? 'Edit produk' : 'Buat produk baru'}
        </Chip>
      </div>

      {tab === 'adj' ? (
        <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
          <label className={labelClass} htmlFor="adj-produk">
            Pilih produk
          </label>
          <div className="relative">
            <Search
              size={18}
              strokeWidth={1.75}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-tinta/40"
            />
            <input
              id="adj-produk"
              type="search"
              value={adjProduct && !adjOpen ? adjProduct.name : adjQuery}
              onChange={(e) => {
                setAdjQuery(e.target.value);
                setAdjId('');
                setAdjOpen(true);
              }}
              onFocus={() => setAdjOpen(true)}
              placeholder="Cari nama produk"
              className={`${inputClass} pl-10`}
            />
            {adjOpen && (
              <ul className="absolute inset-x-0 top-[52px] z-20 max-h-64 overflow-y-auto rounded-panel border border-garis bg-kertas p-2 shadow-panel">
                {adjMatches.length === 0 ? (
                  <li className="px-3 py-3 text-sm text-tinta/65">
'Tidak ada produk bernama itu. Buat dulu di tab Buat produk baru.'
                  </li>
                ) : (
                  adjMatches.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setAdjId(p.id);
                          setAdjQuery(p.name);
                          setAdjOpen(false);
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-tombol px-3 text-left hover:bg-es"
                      >
                        <span className="font-semibold">{p.name}</span>
                        <span className="uang text-sm text-tinta/65">Stok {p.stock}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>

          <span className={`${labelClass} mt-4`}>Mode</span>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Mode adj stock">
            <button
              type="button"
              aria-pressed={adjMode === 'tambah'}
              onClick={() => setAdjMode('tambah')}
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-tombol border font-semibold ${
                adjMode === 'tambah'
                  ? 'border-daun bg-es text-daun'
                  : 'border-garis text-tinta/65'
              }`}
            >
              <Plus size={18} strokeWidth={2} />
              Tambah
            </button>
            <button
              type="button"
              aria-pressed={adjMode === 'kurangi'}
              onClick={() => setAdjMode('kurangi')}
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-tombol border font-semibold ${
                adjMode === 'kurangi'
                  ? 'border-gulamerah bg-gulamerah/10 text-gulamerah'
                  : 'border-garis text-tinta/65'
              }`}
            >
              <Minus size={18} strokeWidth={2} />
              Kurangi
            </button>
          </div>

          <label className={`${labelClass} mt-4`} htmlFor="adj-jumlah">
            {adjMode === 'tambah' ? 'Jumlah penambahan' : 'Jumlah pengurangan'}
          </label>
          <input
            id="adj-jumlah"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={adjQty}
            onChange={(e) => setAdjQty(e.target.value)}
            placeholder="Contoh: 20"
            aria-invalid={Boolean(adjError)}
            className={`${inputClass} uang`}
          />
          {adjProduct && !adjError && (
            <p className="uang mt-2 text-sm text-tinta/65" aria-live="polite">
              {adjQtyFilled && adjPreview?.ok
                ? `Stok ${adjProduct.stock} menjadi ${adjPreview.finalStock}${adjProduct.unit ? ` ${adjProduct.unit}` : ''}`
                : `Stok sekarang ${adjProduct.stock}${adjProduct.unit ? ` ${adjProduct.unit}` : ''}`}
            </p>
          )}
          {adjError && (
            <p
              role="alert"
              className="mt-3 rounded-input bg-gulamerah/10 px-3 py-2.5 text-sm font-semibold text-gulamerah"
            >
              {adjError}
            </p>
          )}
          <button
            type="button"
            onClick={handleAdjust}
            disabled={Boolean(adjError)}
            className="mt-5 min-h-[52px] w-full rounded-tombol bg-daun px-4 font-bold text-kertas disabled:cursor-not-allowed disabled:bg-tinta/30 sm:w-auto sm:px-8"
          >
            {adjMode === 'tambah' ? 'Simpan penambahan' : 'Simpan pengurangan'}
          </button>
        </section>
      ) : (
        <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
          <h2 className="text-xl font-semibold">{editing ? `Edit ${editing.name}` : 'Buat produk baru'}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="produk-nama">
                Nama produk
              </label>
              <input
                id="produk-nama"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Contoh: Es Teh Manis"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="produk-harga">
                Harga (Rp)
              </label>
              <input
                id="produk-harga"
                type="number"
                inputMode="numeric"
                min={1}
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="5000"
                className={`${inputClass} uang`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="produk-stok">
                {editing ? 'Stok' : 'Stok awal'}
              </label>
              <input
                id="produk-stok"
                type="number"
                inputMode="numeric"
                min={0}
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                className={`${inputClass} uang`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="produk-kategori">
                Kategori
              </label>
              <DropdownSelect
                ariaLabel="Kategori"
                value={form.categoryId}
                onChange={(value) =>
                  setForm({
                    ...form,
                    categoryId: value,
                    // Produk baru: Es teh -> tingkat gula, Mie -> tingkat
                    // pedas. Tetap bisa diganti manual di bawah.
                    variant: editing
                      ? form.variant
                      : (defaultVariantForCategory(
                          (categories ?? []).find((c) => c.id === value)?.name,
                        ) ?? ''),
                  })
                }
                options={[
                  { value: '', label: 'Tanpa kategori' },
                  ...(categories ?? []).map((cat) => ({ value: cat.id, label: cat.name })),
                ]}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="produk-kategori-baru">
                Atau buat kategori baru
              </label>
              <input
                id="produk-kategori-baru"
                value={form.newCategory}
                onChange={(e) =>
                  setForm({
                    ...form,
                    newCategory: e.target.value,
                    variant: editing
                      ? form.variant
                      : (defaultVariantForCategory(e.target.value) ?? form.variant),
                  })
                }
                placeholder="Kosongkan kalau pakai kategori di atas"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="produk-deskripsi">
                Deskripsi singkat
              </label>
              <input
                id="produk-deskripsi"
                value={form.description}
                maxLength={60}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Maksimal 60 karakter, tampil di kartu"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <span className={labelClass}>Pilihan tambahan</span>
              <div
                className="grid grid-cols-3 gap-1 rounded-tombol bg-es p-1"
                role="group"
                aria-label="Pilihan tambahan"
              >
                {(
                  [
                    { value: '', label: 'Tidak ada' },
                    { value: 'gula', label: 'Tingkat gula' },
                    { value: 'pedas', label: 'Tingkat pedas' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value || 'tidak-ada'}
                    type="button"
                    aria-pressed={form.variant === opt.value}
                    onClick={() => setForm({ ...form, variant: opt.value })}
                    className={`min-h-[44px] rounded-input px-1 text-sm font-semibold leading-tight ${
                      form.variant === opt.value
                        ? 'bg-daun text-kertas shadow-sm'
                        : 'text-tinta/70 active:bg-kertas'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-sm text-tinta/65">
                {form.variant === 'gula'
                  ? 'Pembeli bisa pilih Tanpa gula, Sedikit, Normal, atau Ekstra di pesanan.'
                  : form.variant === 'pedas'
                    ? 'Pembeli bisa pilih Tidak pedas, Sedang, Pedas, atau Ekstra pedas di pesanan.'
                    : 'Produk ini tidak ditanya pilihan apa pun di pesanan.'}
              </p>
            </div>
            <div>
              <label className={labelClass} htmlFor="produk-satuan">
                Satuan
              </label>
              <input
                id="produk-satuan"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="gelas"
                className={inputClass}
              />
            </div>
            <div>
              <span className={labelClass}>Warna produk</span>
              <div className="flex flex-wrap gap-2">
                {DRINK_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={`Warna ${c.name}`}
                    aria-pressed={form.color === c.hex}
                    onClick={() => setForm({ ...form, color: c.hex })}
                    className={`h-11 w-11 rounded-full ${
                      form.color === c.hex ? 'ring-2 ring-daun ring-offset-2 ring-offset-kertas' : ''
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <span className={labelClass}>Foto (opsional)</span>
              <div className="flex items-center gap-3">
                <ProductThumb
                  product={{ name: form.name || 'Es Teh', color: form.color, imageData: form.imageData }}
                  className="h-16 w-16 rounded-input"
                  letterClassName="text-2xl"
                />
                <FilePickArea
                  accept="image/*"
                  ariaLabel="Pilih foto produk"
                  onFile={(f) => void handlePhoto(f)}
                  onError={(m) => toast(m, 'error')}
                  className="flex min-h-[48px] items-center gap-2 rounded-tombol border border-garis px-4 font-semibold"
                >
                  <ImagePlus size={18} strokeWidth={1.75} />
                  {form.imageData ? 'Ganti foto' : 'Pilih foto'}
                </FilePickArea>
                {form.imageData && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, imageData: undefined })}
                    className="flex min-h-[44px] items-center gap-1 rounded-tombol px-3 font-semibold text-gulamerah"
                  >
                    <X size={18} strokeWidth={1.75} />
                    Hapus foto
                  </button>
                )}
              </div>
              <p className="mt-2 text-sm text-tinta/65">
                Tanpa foto, kartu memakai blok warna produk dan huruf awal nama.
              </p>
            </div>
          </div>

          {formError && (
            <p role="alert" className="mt-4 rounded-input bg-gulamerah/10 px-3 py-2.5 text-sm font-semibold text-gulamerah">
              {formError}
            </p>
          )}

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleSaveProduct}
              className="min-h-[52px] rounded-tombol bg-daun px-8 font-bold text-kertas"
            >
              {editing ? 'Simpan perubahan' : 'Buat produk'}
            </button>
            {editing && (
              <button
                type="button"
                onClick={cancelEdit}
                className="min-h-[52px] rounded-tombol border border-garis px-6 font-semibold"
              >
                Batal edit
              </button>
            )}
          </div>
        </section>
      )}

      <section className="mt-6 rounded-panel border border-garis bg-kertas p-5">
        <h2 className="text-xl font-semibold">Semua produk</h2>
        <p className="mt-1 text-sm text-tinta/65">Ketuk foto produk buat pasang atau ganti gambarnya.</p>
        {sortedProducts.length === 0 ? (
          <p className="mt-3 text-sm text-tinta/65">
            Belum ada produk. Buat yang pertama di tab Buat produk baru.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-garis">
            {sortedProducts.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <FilePickArea
                  accept="image/*"
                  ariaLabel={`Pasang atau ganti foto ${p.name}`}
                  onFile={(f) => void handleListPhoto(f, p)}
                  onError={(m) => toast(m, 'error')}
                  className="block h-11 w-11 shrink-0"
                >
                  <ProductThumb product={p} className="h-11 w-11 rounded-input" letterClassName="text-base" />
                  <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-daun text-kertas">
                    <ImagePlus size={12} strokeWidth={2} />
                  </span>
                </FilePickArea>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className="uang text-sm text-tinta/65">
                    {formatRupiah(p.price)}, stok {p.stock}
                    {p.unit ? ` ${p.unit}` : ''}
                    {p.variant === 'gula'
                      ? ', tingkat gula'
                      : p.variant === 'pedas'
                        ? ', tingkat pedas'
                        : ''}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Edit ${p.name}`}
                  onClick={() => startEdit(p)}
                  className="flex h-11 w-11 items-center justify-center rounded-tombol border border-garis"
                >
                  <Pencil size={18} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  aria-label={`Hapus ${p.name}`}
                  onClick={() => handleDelete(p)}
                  className="flex h-11 w-11 items-center justify-center rounded-tombol border border-garis text-gulamerah"
                >
                  <Trash2 size={18} strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
