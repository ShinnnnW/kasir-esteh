import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive,
  ArrowLeft,
  CloudUpload,
  ChevronRight,
  CreditCard,
  Download,
  FileSpreadsheet,
  ImagePlus,
  PackagePlus,
  Pencil,
  Percent,
  Plus,
  ReceiptText,
  Store,
  Tags,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, DEFAULT_SETTINGS, SETTINGS_ID } from '../db/db';
import { useUi } from '../store/store';
import AdjStock from './AdjStock';
import {
  formatRupiah,
  formatTanggalJam,
  fromDateInput,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toDateInput,
  uid,
} from '../utils/format';
import { compressImage } from '../utils/image';
import { decodeQrImage, validateQrisPayload } from '../utils/qris';
import type { DiscountCode, Settings } from '../types';
import { isDiscountCodeTaken, validateDiscountCodeInput, type DiscountMode } from '../utils/discountCode';
import { downloadText } from '../utils/csv';
import { downloadBlob, ordersToExcel } from '../utils/excel';
import { ORDER_TYPE_LABEL, type Category, type Product } from '../types';
import { defaultVariantForCategory, orderItemName } from '../utils/variant';
import { BlurFade, DropdownSelect, FilePickArea, inputClass, labelClass } from '../components/common/common';
import { AccountSyncPanel } from '../sync/AccountSync';
import { useSyncStore } from '../sync/store';

interface BackupFile {
  app: 'kasir-esteh';
  version: 1;
  exportedAt: number;
  categories: unknown[];
  products: unknown[];
  orders: unknown[];
  stockLogs: unknown[];
  settings: unknown;
  discountCodes?: unknown[];
}

export default function SettingsPage() {
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [], undefined);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const toast = useUi((s) => s.toast);
  const askConfirm = useUi((s) => s.askConfirm);

  const [shopName, setShopName] = useState('');
  const [threshold, setThreshold] = useState('5');
  const [newCategory, setNewCategory] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const discountCodes = useLiveQuery(() => db.discountCodes.toArray(), [], []);
  const [codeForm, setCodeForm] = useState('');
  const [codeMode, setCodeMode] = useState<DiscountMode>('persen');
  const [codeValue, setCodeValue] = useState('');
  const [codeActive, setCodeActive] = useState(true);
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const menu = useUi((s) => s.settingsMenu);
  const setMenu = useUi((s) => s.setSettingsMenu);
  const syncUser = useSyncStore((s) => s.user);
  const isCashier = syncUser?.role === 'CASHIER';
  // Kasir hanya boleh membuka Akun & sync; menu lain milik pemilik.
  const effectiveMenu = isCashier && menu !== 'menu' ? 'akun-sync' : menu;
  const qrisInfo = settings?.qrisPayload ? validateQrisPayload(settings.qrisPayload) : null;

  const orders = useLiveQuery(() => db.orders.toArray(), [], []);
  const [rentang, setRentang] = useState('semua');
  const [dariTanggal, setDariTanggal] = useState('');
  const [sampaiTanggal, setSampaiTanggal] = useState('');

  const uangMasuk = (orders ?? [])
    .filter((o) => o.status === 'PAID')
    .sort((a, b) => (b.paidAt ?? b.createdAt) - (a.paidAt ?? a.createdAt));
  const sekarang = Date.now();
  const totalSejak = (awal: number) =>
    uangMasuk
      .filter((o) => (o.paidAt ?? o.createdAt) >= awal)
      .reduce((sum, o) => sum + o.total, 0);
  const hariMs = 24 * 60 * 60 * 1000;
  const rentangWaktu: Record<string, [number, number]> = {
    'hari-ini': [startOfDay(new Date(sekarang)), startOfDay(new Date(sekarang)) + hariMs],
    kemarin: [
      startOfDay(new Date(sekarang)) - hariMs,
      startOfDay(new Date(sekarang)),
    ],
    'minggu-ini': [startOfWeek(new Date(sekarang)), Infinity],
    'bulan-ini': [startOfMonth(new Date(sekarang)), Infinity],
    'bulan-lalu': [
      startOfMonth(new Date(new Date(sekarang).getFullYear(), new Date(sekarang).getMonth() - 1, 1)),
      startOfMonth(new Date(sekarang)),
    ],
    sendiri: [
      dariTanggal ? (fromDateInput(dariTanggal) ?? 0) : 0,
      sampaiTanggal ? (fromDateInput(sampaiTanggal, true) ?? Infinity) + 1 : Infinity,
    ],
  };
  const [awalRentang, akhirRentang] = rentangWaktu[rentang] ?? [0, Infinity];
  const keuanganTampil = uangMasuk.filter((o) => {
    const waktu = o.paidAt ?? o.createdAt;
    return waktu >= awalRentang && waktu < akhirRentang;
  });
  const totalTampil = keuanganTampil.reduce((sum, o) => sum + o.total, 0);

  const tarikExcel = () => {
    downloadBlob(
      `data-keuangan-${toDateInput(Date.now())}.xlsx`,
      ordersToExcel([...keuanganTampil].reverse()),
    );
    toast('Data keuangan ditarik ke Excel');
  };

  useEffect(() => {
    if (settings) {
      setShopName(settings.shopName);
      setThreshold(String(settings.lowStockThreshold));
    }
  }, [settings?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSettings = async (patch: Partial<Settings>) => {
    const current = settings ?? { ...DEFAULT_SETTINGS };
    await db.settings.put({ ...current, ...patch, id: SETTINGS_ID, updatedAt: Date.now() });
  };

  const handleQrUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      // Decode dari file asli sebelum dikompres, supaya payload QRIS terbaca
      // utuh untuk QR dinamis bernominal otomatis di layar bayar.
      const [data, payload] = await Promise.all([
        compressImage(file, 800),
        decodeQrImage(file, (candidate) => validateQrisPayload(candidate) !== null),
      ]);
      const qrisPayload = payload && validateQrisPayload(payload) ? payload.trim() : '';
      await saveSettings({ danaQrImage: data, qrisPayload });
      toast(
        qrisPayload
          ? 'QRIS tersimpan, nominal terisi otomatis saat bayar'
          : 'QR tersimpan, nominal diketik manual saat bayar',
      );
    } catch {
      toast('Gambar QR tidak bisa dibaca. Coba gambar lain.', 'error');
    }
  };

  const handleSaveShop = async () => {
    const name = shopName.trim();
    const limit = parseInt(threshold, 10);
    if (!name) {
      toast('Nama toko wajib diisi.', 'error');
      return;
    }
    if (Number.isNaN(limit) || limit < 0) {
      toast('Batas stok menipis tidak boleh negatif.', 'error');
      return;
    }
    await saveSettings({ shopName: name, lowStockThreshold: limit });
    toast('Pengaturan toko disimpan');
  };

  const handleAddCategory = async () => {
    const name = newCategory.trim();
    if (!name) {
      toast('Nama kategori wajib diisi.', 'error');
      return;
    }
    if ((categories ?? []).some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
      toast('Nama sudah dipakai. Pakai nama lain, misalnya tambahkan ukuran.', 'error');
      return;
    }
    await db.categories.add({ id: uid(), name, updatedAt: Date.now() });
    setNewCategory('');
    toast(`Kategori ${name} ditambah`);
  };

  const handleRenameCategory = async (id: string) => {
    const name = editingCategoryName.trim();
    if (!name) {
      toast('Nama kategori wajib diisi.', 'error');
      return;
    }
    if (
      (categories ?? []).some(
        (c) => c.id !== id && c.name.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      toast('Nama sudah dipakai. Pakai nama lain, misalnya tambahkan ukuran.', 'error');
      return;
    }
    await db.categories.update(id, { name, updatedAt: Date.now() });
    setEditingCategoryId(null);
    toast('Nama kategori disimpan');
  };

  const handleDeleteCategory = (id: string, name: string) => {
    const used = (products ?? []).filter((p) => p.categoryId === id).length;
    askConfirm({
      title: `Hapus kategori ${name}?`,
      message:
        used > 0
          ? `${used} produk memakai kategori ini. Produknya tetap ada, hanya kategorinya dilepas.`
          : 'Kategori ini hilang dari chip Home.',
      confirmLabel: 'Hapus kategori',
      danger: true,
      onConfirm: async () => {
        await db.transaction('rw', db.categories, db.products, async () => {
          const affected = await db.products.where('categoryId').equals(id).toArray();
          for (const p of affected) {
            await db.products.update(p.id, { categoryId: undefined, updatedAt: Date.now() });
          }
          await db.categories.delete(id);
        });
        toast(`Kategori ${name} dihapus`);
      },
    });
  };

  const resetCodeForm = () => {
    setCodeForm('');
    setCodeMode('persen');
    setCodeValue('');
    setCodeActive(true);
    setEditingCodeId(null);
  };

  const handleSaveDiscountCode = async () => {
    const result = validateDiscountCodeInput(codeForm, codeMode, codeValue);
    if (!result.ok) {
      toast(result.message, 'error');
      return;
    }
    if (isDiscountCodeTaken(discountCodes ?? [], result.code, editingCodeId ?? undefined)) {
      toast('Kode sudah dipakai. Pakai kode lain.', 'error');
      return;
    }
    const now = Date.now();
    try {
      if (editingCodeId) {
        await db.discountCodes.update(editingCodeId, {
          code: result.code,
          mode: result.mode,
          value: result.value,
          active: codeActive,
          updatedAt: now,
        });
        toast(`Kode ${result.code} disimpan`);
      } else {
        await db.discountCodes.add({
          id: uid(),
          code: result.code,
          mode: result.mode,
          value: result.value,
          active: codeActive,
          createdAt: now,
          updatedAt: now,
        });
        toast(`Kode ${result.code} dibuat`);
      }
      resetCodeForm();
    } catch {
      toast('Kode sudah dipakai. Pakai kode lain.', 'error');
    }
  };

  const handleEditDiscountCode = (item: DiscountCode) => {
    setEditingCodeId(item.id);
    setCodeForm(item.code);
    setCodeMode(item.mode);
    setCodeValue(String(item.value));
    setCodeActive(item.active);
  };

  const handleToggleDiscountCode = async (item: DiscountCode) => {
    await db.discountCodes.update(item.id, { active: !item.active, updatedAt: Date.now() });
    toast(item.active ? `Kode ${item.code} dinonaktifkan` : `Kode ${item.code} diaktifkan`);
  };

  const handleDeleteDiscountCode = (item: DiscountCode) => {
    askConfirm({
      title: `Hapus kode ${item.code}?`,
      message: 'Kode ini tidak bisa dipakai lagi. Riwayat order yang sudah memakai kode ini tidak berubah.',
      confirmLabel: 'Hapus kode',
      danger: true,
      onConfirm: async () => {
        await db.discountCodes.delete(item.id);
        if (editingCodeId === item.id) resetCodeForm();
        toast(`Kode ${item.code} dihapus`);
      },
    });
  };

  const exportBackup = async () => {
    const backup: BackupFile = {
      app: 'kasir-esteh',
      version: 1,
      exportedAt: Date.now(),
      categories: await db.categories.toArray(),
      products: await db.products.toArray(),
      orders: await db.orders.toArray(),
      stockLogs: await db.stockLogs.toArray(),
      settings: (await db.settings.get(SETTINGS_ID)) ?? DEFAULT_SETTINGS,
      discountCodes: await db.discountCodes.toArray(),
    };
    downloadText(
      `backup-kasir-esteh-${toDateInput(Date.now())}.json`,
      JSON.stringify(backup, null, 2),
      'application/json',
    );
    toast('Backup diunduh');
  };

  const importBackup = async (file: File | undefined) => {
    if (!file) return;
    let parsed: BackupFile;
    try {
      parsed = JSON.parse(await file.text()) as BackupFile;
    } catch {
      toast('File backup tidak bisa dibaca. Pilih file JSON hasil ekspor dari aplikasi ini.', 'error');
      return;
    }
    if (
      parsed.app !== 'kasir-esteh' ||
      !Array.isArray(parsed.categories) ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.orders)
    ) {
      toast('File itu bukan backup Kasir Es Teh. Pilih file JSON hasil ekspor dari aplikasi ini.', 'error');
      return;
    }
    askConfirm({
      title: 'Impor backup ini?',
      message: 'Data di perangkat ini diganti seluruhnya dengan isi backup, termasuk QRIS dan riwayat.',
      confirmLabel: 'Impor backup',
      danger: true,
      onConfirm: async () => {
        await db.transaction(
          'rw',
          [db.categories, db.products, db.orders, db.stockLogs, db.settings, db.discountCodes, db.syncMeta, db.outbox],
          async () => {
            await db.categories.clear();
            await db.products.clear();
            await db.orders.clear();
            await db.stockLogs.clear();
            await db.discountCodes.clear();
            await db.syncMeta.clear();
            await db.outbox.clear();
            await db.discountCodes.bulkPut((parsed.discountCodes ?? []) as never[]);
            await db.categories.bulkPut(parsed.categories as never[]);
            const catName = new Map(
              (parsed.categories as Category[]).map((c) => [c.id, c.name]),
            );
            const importedProducts = (parsed.products as Product[]).map((p) =>
              p.variant === undefined
                ? {
                    ...p,
                    variant: defaultVariantForCategory(
                      p.categoryId ? catName.get(p.categoryId) : undefined,
                    ),
                  }
                : p,
            );
            await db.products.bulkPut(importedProducts as never[]);
            await db.orders.bulkPut(parsed.orders as never[]);
            await db.stockLogs.bulkPut((parsed.stockLogs ?? []) as never[]);
            if (parsed.settings) {
              await db.settings.put({ ...(parsed.settings as object), id: SETTINGS_ID } as never);
            }
          },
        );
        toast('Backup diimpor');
      },
    });
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5 sm:px-6 lg:pb-10">
      <BlurFade transitionKey={effectiveMenu} animateOnMount={false}>
      {effectiveMenu === 'menu' ? (
        <>
          <h1 className="text-[28px] font-bold leading-tight">Pengaturan</h1>
          <nav aria-label="Menu pengaturan" className="mt-5 overflow-hidden rounded-panel border border-garis bg-kertas">
            {(
              [
                { id: 'akun-sync', label: 'Akun & sync', desc: 'Masuk akun dan sinkron antar device', icon: CloudUpload },
                { id: 'payment', label: 'Payment', desc: 'QRIS buat menerima pembayaran', icon: CreditCard },
                { id: 'adj-stock', label: 'Adj stock', desc: 'Tambah dan kurangi stok, buat dan edit produk', icon: PackagePlus },
                { id: 'kategori', label: 'Kategori', desc: 'Tambah, ubah, dan hapus kategori produk', icon: Tags },
                { id: 'kode-diskon', label: 'Kode diskon', desc: 'Buat kode potongan buat pembeli', icon: Percent },
                { id: 'keuangan', label: 'Data keuangan', desc: 'Uang masuk dan tarik ke Excel', icon: ReceiptText },
                { id: 'toko', label: 'Toko', desc: 'Nama toko dan batas stok menipis', icon: Store },
                { id: 'backup', label: 'Backup data', desc: 'Ekspor dan impor data perangkat ini', icon: Archive },
              ] as const
            )
              .filter((item) => !isCashier || item.id === 'akun-sync')
              .map((item, i) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMenu(item.id)}
                className={`flex min-h-[64px] w-full items-center gap-3 px-5 py-3 text-left ${
                  i > 0 ? 'border-t border-garis' : ''
                }`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-tombol bg-es text-daun">
                  <item.icon size={22} strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{item.label}</span>
                  <span className="block truncate text-sm text-tinta/65">{item.desc}</span>
                </span>
                <ChevronRight size={20} strokeWidth={1.75} className="shrink-0 text-tinta/40" />
              </button>
            ))}
          </nav>
        </>
      ) : (
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Kembali ke menu pengaturan"
            onClick={() => setMenu('menu')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-garis bg-kertas"
          >
            <ArrowLeft size={20} strokeWidth={1.75} />
          </button>
          <h1 className="text-[28px] font-bold leading-tight">
            {
              {
                'akun-sync': 'Akun & sync',
                'adj-stock': 'Adj stock',
                payment: 'Payment',
                kategori: 'Kategori',
                'kode-diskon': 'Kode diskon',
                keuangan: 'Data keuangan',
                toko: 'Toko',
                backup: 'Backup data',
              }[effectiveMenu]
            }
          </h1>
        </div>
      )}

      {effectiveMenu === 'akun-sync' && <AccountSyncPanel />}

      {effectiveMenu === 'adj-stock' && <AdjStock />}

      {effectiveMenu === 'payment' && (
      <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
        <h2 className="text-xl font-semibold">QRIS</h2>
        <p className="mt-1 text-sm text-tinta/65">
          Unggah gambar QRIS usaha, misalnya dari DANA Bisnis atau GoPay Merchant. Di layar
          bayar, aplikasi membuat QR dari QRIS ini dengan nominal total order sudah terisi,
          jadi pembeli tinggal memindai dan membayar tanpa mengetik harga. QR profil pribadi
          bukan QRIS dan tidak bisa dipindai aplikasi pembayaran lain, jadi jangan pakai QR
          itu.
        </p>
        {settings?.danaQrImage &&
          (qrisInfo ? (
            <p className="mt-3 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-daun">
              QRIS dinamis siap{qrisInfo.merchantName ? ` untuk ${qrisInfo.merchantName}` : ''}.
              Nominal terisi otomatis saat pembeli memindai.
            </p>
          ) : (
            <p className="mt-3 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-seduhan">
              QR biasa terpasang. Gambar ini bukan QRIS yang terbaca, jadi pembeli mengetik
              nominal manual. Unggah QRIS usaha supaya nominal terisi otomatis.
            </p>
          ))}
        <div className="mt-4 flex flex-wrap items-start gap-4">
          {settings?.danaQrImage ? (
            <img
              src={settings.danaQrImage}
              alt="QRIS toko"
              className="h-44 w-44 rounded-panel border border-garis object-contain"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-panel border border-dashed border-garis px-4 text-center text-sm text-tinta/65">
              QRIS belum diunggah
            </div>
          )}
          <div>
            <FilePickArea
              accept="image/*"
              ariaLabel="Pilih gambar QRIS"
              onFile={(f) => void handleQrUpload(f)}
              onError={(m) => toast(m, 'error')}
              className="flex min-h-[48px] items-center gap-2 rounded-tombol bg-daun px-5 font-semibold text-kertas"
            >
              <ImagePlus size={18} strokeWidth={1.75} />
              {settings?.danaQrImage ? 'Ganti QRIS' : 'Unggah QRIS'}
            </FilePickArea>
            {settings?.danaQrImage && (
              <button
                type="button"
                onClick={() =>
                  askConfirm({
                    title: 'Hapus QRIS?',
                    message: 'Layar bayar tidak bisa dipakai sampai QR baru diunggah.',
                    confirmLabel: 'Hapus QR',
                    danger: true,
                    onConfirm: async () => {
                      await saveSettings({ danaQrImage: '', qrisPayload: '' });
                      toast('QRIS dihapus');
                    },
                  })
                }
                className="mt-2 flex min-h-[44px] items-center gap-2 rounded-tombol px-3 font-semibold text-gulamerah"
              >
                <Trash2 size={18} strokeWidth={1.75} />
                Hapus QR
              </button>
            )}
          </div>
        </div>
      </section>)}

      {effectiveMenu === 'toko' && (
      <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
        <h2 className="text-xl font-semibold">Toko</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="nama-toko">
              Nama toko
            </label>
            <input
              id="nama-toko"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="batas-menipis">
              Batas stok menipis
            </label>
            <input
              id="batas-menipis"
              type="number"
              inputMode="numeric"
              min={0}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className={`${inputClass} uang`}
            />
            <p className="mt-1.5 text-sm text-tinta/65">
              Stok di angka ini atau di bawahnya ditandai Menipis.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSaveShop}
          className="mt-5 min-h-[52px] rounded-tombol bg-daun px-8 font-bold text-kertas"
        >
          Simpan pengaturan toko
        </button>
      </section>)}

      {effectiveMenu === 'kategori' && (
      <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
        <h2 className="text-xl font-semibold">Kategori</h2>
        <ul className="mt-2 divide-y divide-garis">
          {(categories ?? []).map((cat) => (
            <li key={cat.id} className="flex items-center gap-2 py-2.5">
              {editingCategoryId === cat.id ? (
                <>
                  <input
                    value={editingCategoryName}
                    onChange={(e) => setEditingCategoryName(e.target.value)}
                    aria-label="Nama kategori baru"
                    className={`${inputClass} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => handleRenameCategory(cat.id)}
                    className="min-h-[44px] shrink-0 rounded-tombol bg-daun px-4 font-semibold text-kertas"
                  >
                    Simpan
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCategoryId(null)}
                    className="min-h-[44px] shrink-0 rounded-tombol border border-garis px-4 font-semibold"
                  >
                    Kembali
                  </button>
                </>
              ) : (
                <>
                  <span className="flex-1 font-semibold">{cat.name}</span>
                  <span className="uang text-sm text-tinta/65">
                    {(products ?? []).filter((p) => p.categoryId === cat.id).length} produk
                  </span>
                  <button
                    type="button"
                    aria-label={`Ubah kategori ${cat.name}`}
                    onClick={() => {
                      setEditingCategoryId(cat.id);
                      setEditingCategoryName(cat.name);
                    }}
                    className="flex h-11 w-11 items-center justify-center rounded-tombol border border-garis"
                  >
                    <Pencil size={18} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus kategori ${cat.name}`}
                    onClick={() => handleDeleteCategory(cat.id, cat.name)}
                    className="flex h-11 w-11 items-center justify-center rounded-tombol border border-garis text-gulamerah"
                  >
                    <Trash2 size={18} strokeWidth={1.75} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {(categories ?? []).length === 0 && (
          <p className="mt-3 text-sm text-tinta/65">Belum ada kategori. Tambah yang pertama di bawah.</p>
        )}
        <div className="mt-4 flex gap-2">
          <input
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            placeholder="Nama kategori baru"
            aria-label="Nama kategori baru"
            className={`${inputClass} flex-1`}
          />
          <button
            type="button"
            onClick={handleAddCategory}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-tombol bg-daun px-4 font-semibold text-kertas"
          >
            <Plus size={18} strokeWidth={1.75} />
            Tambah
          </button>
        </div>
      </section>)}

      {effectiveMenu === 'kode-diskon' && (
      <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
        <h2 className="text-xl font-semibold">Kode diskon</h2>
        <p className="mt-1 text-sm text-tinta/65">
          Pembeli menyebut kodenya, kasir memasukkannya di panel Pesanan. Tanpa kode, tidak
          ada potongan.
        </p>
        {(discountCodes ?? []).length === 0 ? (
          <p className="mt-4 rounded-tombol bg-es px-4 py-3 text-sm text-tinta/65">
            Belum ada kode diskon. Buat kode pertama di bawah, misalnya HEMAT10 untuk potongan
            10%.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-garis">
            {[...(discountCodes ?? [])]
              .sort((a, b) => a.code.localeCompare(b.code))
              .map((item) => (
                <li key={item.id} className="flex items-center gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold tracking-wide">{item.code}</p>
                    <p className="uang text-sm text-tinta/65">
                      {item.mode === 'persen' ? `${item.value}%` : formatRupiah(item.value)}
                      {' · '}
                      {item.active ? 'Aktif' : 'Nonaktif'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleDiscountCode(item)}
                    className={`min-h-[40px] shrink-0 rounded-full px-3.5 text-[13px] font-semibold ${
                      item.active ? 'bg-es text-daun' : 'border border-garis text-tinta/60'
                    }`}
                  >
                    {item.active ? 'Aktif' : 'Nonaktif'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Ubah kode ${item.code}`}
                    onClick={() => handleEditDiscountCode(item)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-tombol border border-garis"
                  >
                    <Pencil size={18} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus kode ${item.code}`}
                    onClick={() => handleDeleteDiscountCode(item)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-tombol border border-garis text-gulamerah"
                  >
                    <Trash2 size={18} strokeWidth={1.75} />
                  </button>
                </li>
              ))}
          </ul>
        )}

        <div className="mt-5 border-t border-garis pt-4">
          <h3 className="font-semibold">{editingCodeId ? 'Ubah kode' : 'Buat kode baru'}</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_8rem]">
            <div>
              <label className={labelClass} htmlFor="kode-diskon-teks">Kode</label>
              <input
                id="kode-diskon-teks"
                value={codeForm}
                onChange={(e) => setCodeForm(e.target.value.toUpperCase())}
                placeholder="HEMAT10"
                autoCapitalize="characters"
                autoCorrect="off"
                className={`${inputClass} font-semibold uppercase tracking-wide`}
              />
            </div>
            <div>
              <span className={labelClass}>Jenis</span>
              <div className="flex overflow-hidden rounded-input border border-garis" role="group" aria-label="Jenis diskon">
                <button
                  type="button"
                  aria-pressed={codeMode === 'persen'}
                  onClick={() => setCodeMode('persen')}
                  className={`min-h-[44px] px-4 font-semibold ${codeMode === 'persen' ? 'bg-daun text-kertas' : 'bg-kertas'}`}
                >
                  %
                </button>
                <button
                  type="button"
                  aria-pressed={codeMode === 'nominal'}
                  onClick={() => setCodeMode('nominal')}
                  className={`min-h-[44px] px-4 font-semibold ${codeMode === 'nominal' ? 'bg-daun text-kertas' : 'bg-kertas'}`}
                >
                  Rp
                </button>
              </div>
            </div>
            <div>
              <label className={labelClass} htmlFor="kode-diskon-nilai">
                {codeMode === 'persen' ? 'Persen' : 'Nominal'}
              </label>
              <input
                id="kode-diskon-nilai"
                inputMode="numeric"
                value={codeValue}
                onChange={(e) => setCodeValue(e.target.value.replace(/\D/g, ''))}
                placeholder={codeMode === 'persen' ? '10' : '5000'}
                className={`${inputClass} uang text-right`}
              />
            </div>
          </div>
          <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-semibold">
            <input
              type="checkbox"
              checked={codeActive}
              onChange={(e) => setCodeActive(e.target.checked)}
              className="h-5 w-5 accent-[#0A7C9C]"
            />
            Kode aktif, bisa dipakai kasir
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleSaveDiscountCode()}
              className="flex min-h-[48px] items-center gap-1.5 rounded-tombol bg-daun px-5 font-bold text-kertas"
            >
              <Plus size={18} strokeWidth={1.75} />
              {editingCodeId ? 'Simpan kode' : 'Buat kode'}
            </button>
            {editingCodeId && (
              <button
                type="button"
                onClick={resetCodeForm}
                className="min-h-[48px] rounded-tombol border border-garis px-5 font-semibold"
              >
                Kembali
              </button>
            )}
          </div>
        </div>
      </section>)}

      {effectiveMenu === 'backup' && (
      <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
        <h2 className="text-xl font-semibold">Backup data</h2>
        <p className="mt-1 text-sm text-tinta/65">
          Data hanya tersimpan di perangkat ini. Ekspor backup secara berkala supaya aman kalau
          perangkat ganti atau browser dibersihkan.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={exportBackup}
            className="flex min-h-[44px] items-center gap-2 rounded-tombol bg-daun px-5 font-semibold text-kertas"
          >
            <Download size={18} strokeWidth={1.75} />
            Ekspor backup JSON
          </button>
          <FilePickArea
            accept="application/json,.json"
            ariaLabel="Pilih file backup JSON"
            onFile={(f) => void importBackup(f)}
            onError={(m) => toast(m, 'error')}
            className="flex min-h-[48px] items-center gap-2 rounded-tombol border border-garis px-5 font-semibold"
          >
            <Upload size={18} strokeWidth={1.75} />
            Impor backup JSON
          </FilePickArea>
        </div>
      </section>)}

      {effectiveMenu === 'keuangan' && (
        <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Hari ini', nilai: totalSejak(startOfDay(new Date(sekarang))) },
              { label: 'Minggu ini', nilai: totalSejak(startOfWeek(new Date(sekarang))) },
              { label: 'Bulan ini', nilai: totalSejak(startOfMonth(new Date(sekarang))) },
            ].map((ringkas) => (
              <div key={ringkas.label} className="rounded-input bg-es px-3 py-3">
                <p className="text-sm text-tinta/65">{ringkas.label}</p>
                <p className="uang mt-0.5 font-bold text-daun">{formatRupiah(ringkas.nilai)}</p>
              </div>
            ))}
          </div>

          <div className="mt-5">
            <span className={labelClass}>Pilihan tanggal</span>
            <DropdownSelect
              ariaLabel="Pilihan tanggal"
              value={rentang}
              onChange={setRentang}
              options={[
                { value: 'semua', label: 'Semua tanggal' },
                { value: 'hari-ini', label: 'Hari ini' },
                { value: 'kemarin', label: 'Kemarin' },
                { value: 'minggu-ini', label: 'Minggu ini' },
                { value: 'bulan-ini', label: 'Bulan ini' },
                { value: 'bulan-lalu', label: 'Bulan lalu' },
                { value: 'sendiri', label: 'Rentang sendiri' },
              ]}
            />
          </div>
          {rentang === 'sendiri' && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="keuangan-dari">
                Dari tanggal
              </label>
              <input
                id="keuangan-dari"
                type="date"
                value={dariTanggal}
                onChange={(e) => setDariTanggal(e.target.value)}
                className={`${inputClass} uang`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="keuangan-sampai">
                Sampai tanggal
              </label>
              <input
                id="keuangan-sampai"
                type="date"
                value={sampaiTanggal}
                onChange={(e) => setSampaiTanggal(e.target.value)}
                className={`${inputClass} uang`}
              />
            </div>
          </div>

          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="uang text-sm text-tinta/65">
              {keuanganTampil.length} transaksi, total{' '}
              <span className="font-bold text-daun">{formatRupiah(totalTampil)}</span>
            </p>
            <button
              type="button"
              onClick={tarikExcel}
              className="flex min-h-[48px] items-center gap-2 rounded-tombol bg-daun px-5 font-bold text-kertas"
            >
              <FileSpreadsheet size={20} strokeWidth={1.75} />
              Tarik ke Excel
            </button>
          </div>

          {keuanganTampil.length === 0 ? (
            <p className="mt-5 text-sm text-tinta/65">Belum ada uang masuk di rentang ini.</p>
          ) : (
            <ul className="mt-3 divide-y divide-garis">
              {keuanganTampil.slice(0, 50).map((order) => (
                <li key={order.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="uang font-semibold">
                      {order.number}
                      <span className="ml-2 text-sm font-normal text-tinta/65">
                        {ORDER_TYPE_LABEL[order.type]}{order.tableNumber ? ` · Meja ${order.tableNumber}` : ''}
                      </span>
                    </p>
                    <p className="truncate text-sm text-tinta/65">
                      {order.items.map((i) => `${orderItemName(i)} x${i.qty}`).join(', ')}
                    </p>
                    <p className="uang text-sm text-tinta/65">
                      {formatTanggalJam(order.paidAt ?? order.createdAt)}
                    </p>
                  </div>
                  <span className="uang shrink-0 font-bold text-daun">
                    {formatRupiah(order.total)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      </BlurFade>
    </div>
  );
}
