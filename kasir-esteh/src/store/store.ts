import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Order, OrderType, PaymentMethod, Product } from '../types';
import { defaultVariantLevel } from '../utils/variant';

export interface ActiveItem {
  productId: string;
  qty: number;
  addedAt: number;
  /**
   * Tingkat pilihan tambahan baris ini (gula/pedas). Item dari keranjang
   * versi lama tidak punya field ini dan dianggap tingkat default produk.
   */
  variantLevel?: string;
}

/** Baris cocok bila produk sama dan tingkatnya sama (lama tanpa tingkat = default). */
function sameLine(item: ActiveItem, productId: string, level: string | undefined): boolean {
  return item.productId === productId && (item.variantLevel ?? level) === level;
}

function totalQtyOf(items: ActiveItem[], productId: string): number {
  return items.filter((i) => i.productId === productId).reduce((s, i) => s + i.qty, 0);
}

interface ActiveOrderState {
  items: ActiveItem[];
  type: OrderType;
  /** Nomor meja terpilih untuk makan di tempat, null bila belum dipilih. */
  tableNumber: number | null;
  /** Snapshot kode diskon yang sedang dipakai, null bila tidak ada. */
  appliedDiscountCode: { code: string; mode: 'nominal' | 'persen'; value: number } | null;
  /** Metode pembayaran terpilih di panel Pesanan. QRIS default tiap order baru. */
  paymentMethod: PaymentMethod;
  addItem: (product: Product) => 'ok' | 'stok-kurang';
  setQty: (
    productId: string,
    level: string | undefined,
    qty: number,
    stock: number,
  ) => 'ok' | 'stok-kurang';
  setVariantLevel: (
    productId: string,
    fromLevel: string | undefined,
    toLevel: string,
    stock: number,
  ) => 'ok' | 'stok-kurang';
  /** Tanpa level: hapus semua baris produk itu (mis. produk dihapus). */
  removeItem: (productId: string, level?: string) => void;
  setType: (type: OrderType) => void;
  setTableNumber: (tableNumber: number | null) => void;
  applyDiscountCode: (code: { code: string; mode: 'nominal' | 'persen'; value: number }) => void;
  removeDiscountCode: () => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  clear: () => void;
}

export const useActiveOrder = create<ActiveOrderState>()(
  persist(
    (set, get) => ({
      items: [],
      type: 'DINE_IN',
      tableNumber: null,
      appliedDiscountCode: null,
      paymentMethod: 'DANA_QR',
      addItem: (product) => {
        const level = product.variant ? defaultVariantLevel(product.variant) : undefined;
        // Cap stok lintas baris: semua tingkat produk ini dijumlah.
        if (totalQtyOf(get().items, product.id) + 1 > product.stock) return 'stok-kurang';
        const existing = get().items.find((i) => sameLine(i, product.id, level));
        set((s) => ({
          items: existing
            ? s.items.map((i) =>
                i === existing ? { ...i, qty: i.qty + 1, variantLevel: level } : i,
              )
            : [...s.items, { productId: product.id, qty: 1, addedAt: Date.now(), variantLevel: level }],
        }));
        return 'ok';
      },
      setQty: (productId, level, qty, stock) => {
        const items = get().items;
        const line = items.find((i) => sameLine(i, productId, level));
        if (!line) return 'ok';
        const others = totalQtyOf(items, productId) - line.qty;
        if (qty > 0 && others + qty > stock) return 'stok-kurang';
        if (qty <= 0) {
          set((s) => ({ items: s.items.filter((i) => i !== line) }));
          return 'ok';
        }
        set((s) => ({
          items: s.items.map((i) => (i === line ? { ...i, qty, variantLevel: level } : i)),
        }));
        return 'ok';
      },
      setVariantLevel: (productId, fromLevel, toLevel, stock) => {
        const items = get().items;
        const line = items.find((i) => sameLine(i, productId, fromLevel));
        if (!line) return 'ok';
        if (totalQtyOf(items, productId) > stock) return 'stok-kurang';
        const target = items.find((i) => i !== line && sameLine(i, productId, toLevel));
        set((s) => ({
          items: target
            ? s.items
                .filter((i) => i !== line)
                .map((i) => (i === target ? { ...i, qty: i.qty + line.qty, variantLevel: toLevel } : i))
            : s.items.map((i) => (i === line ? { ...i, variantLevel: toLevel } : i)),
        }));
        return 'ok';
      },
      removeItem: (productId, level) =>
        set((s) => ({
          items:
            level === undefined
              ? s.items.filter((i) => i.productId !== productId)
              : s.items.filter((i) => !sameLine(i, productId, level)),
        })),
      setType: (type) => set({ type }),
      setTableNumber: (tableNumber) => set({ tableNumber }),
      applyDiscountCode: (appliedDiscountCode) => set({ appliedDiscountCode }),
      removeDiscountCode: () => set({ appliedDiscountCode: null }),
      setPaymentMethod: (paymentMethod) => set({ paymentMethod }),
      clear: () =>
        set({ items: [], type: 'DINE_IN', tableNumber: null, appliedDiscountCode: null, paymentMethod: 'DANA_QR' }),
    }),
    { name: 'kasir-esteh-order-aktif' },
  ),
);

/** Diskon rupiah dari mode nominal/persen, tidak melebihi subtotal. */
export function computeDiscount(subtotal: number, mode: 'nominal' | 'persen', value: number): number {
  if (subtotal <= 0 || value <= 0) return 0;
  const raw = mode === 'persen' ? Math.floor((subtotal * Math.min(value, 100)) / 100) : value;
  return Math.min(raw, subtotal);
}

export type Page = 'home' | 'riwayat' | 'pengaturan';

/** Subview di dalam Pengaturan. Adj stock tinggal di sini, bukan tab sendiri. */
export type SettingsMenu =
  | 'menu'
  | 'adj-stock'
  | 'payment'
  | 'kategori'
  | 'kode-diskon'
  | 'keuangan'
  | 'toko'
  | 'backup'
  | 'akun-sync';

export interface ToastItem {
  id: number;
  message: string;
  tone: 'ok' | 'error';
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface UiState {
  page: Page;
  setPage: (page: Page) => void;
  settingsMenu: SettingsMenu;
  setSettingsMenu: (menu: SettingsMenu) => void;
  orderDrawerOpen: boolean;
  setOrderDrawerOpen: (open: boolean) => void;
  paymentOpen: boolean;
  setPaymentOpen: (open: boolean) => void;
  successOrder: Order | null;
  setSuccessOrder: (order: Order | null) => void;
  toasts: ToastItem[];
  toast: (message: string, tone?: 'ok' | 'error') => void;
  dismissToast: (id: number) => void;
  confirm: ConfirmRequest | null;
  askConfirm: (req: ConfirmRequest) => void;
  closeConfirm: () => void;
}

let toastSeq = 0;

export const useUi = create<UiState>()((set) => ({
  page: 'home',
  setPage: (page) => set({ page, orderDrawerOpen: false }),
  settingsMenu: 'menu',
  setSettingsMenu: (settingsMenu) => set({ settingsMenu }),
  orderDrawerOpen: false,
  setOrderDrawerOpen: (orderDrawerOpen) => set({ orderDrawerOpen }),
  paymentOpen: false,
  setPaymentOpen: (paymentOpen) => set({ paymentOpen }),
  successOrder: null,
  setSuccessOrder: (successOrder) => set({ successOrder }),
  toasts: [],
  toast: (message, tone = 'ok') => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 2200);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  confirm: null,
  askConfirm: (confirm) => set({ confirm }),
  closeConfirm: () => set({ confirm: null }),
}));
