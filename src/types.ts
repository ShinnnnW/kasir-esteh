export interface Category {
  id: string;
  name: string;
  /** Terakhir diubah, untuk sync LWW. Kategori lama/seed belum punya field ini (dianggap 0). */
  updatedAt?: number;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
  categoryId?: string;
  description?: string;
  imageData?: string;
  /**
   * Pilihan tambahan per item pesanan yang dipilih pemilik di form produk:
   * 'gula' untuk minuman, 'pedas' untuk makanan, undefined = tidak ada.
   * Produk lama diisi migrasi DB v4 berdasarkan kategori.
   */
  variant?: VariantKind;
  color: string;
  unit?: string;
  createdAt: number;
  updatedAt: number;
}

export type VariantKind = 'gula' | 'pedas';

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  qty: number;
  /** Jenis pilihan tambahan saat order dibuat. Order lama tidak punya field ini. */
  variant?: VariantKind;
  /** Tingkat terpilih, mis. gula 'sedikit' atau pedas 'ekstra'. */
  variantLevel?: string;
}

export interface DiscountCode {
  id: string;
  /** Selalu tersimpan huruf besar, unik tidak peka huruf besar/kecil. */
  code: string;
  mode: 'nominal' | 'persen';
  value: number;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export type OrderType = 'DINE_IN' | 'TAKE_AWAY' | 'DELIVERY';
export type OrderStatus = 'PAID' | 'CANCELLED';
export type PaymentMethod = 'DANA_QR' | 'TUNAI';

export interface Order {
  id: string;
  number: string;
  type: OrderType;
  /** Nomor meja 1-10, hanya order makan di tempat. Order lama tidak punya field ini. */
  tableNumber?: number;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  /** Kode diskon yang dipakai, bila ada. Order lama tidak punya field ini. */
  discountCode?: string;
  total: number;
  paymentMethod: PaymentMethod;
  /** Uang tunai yang diterima dari pembeli. Hanya order TUNAI, order lama tidak punya field ini. */
  cashReceived?: number;
  /** Kembalian tunai ke pembeli. Hanya order TUNAI. */
  change?: number;
  status: OrderStatus;
  /** Snapshot kasir yang melayani, diisi bila login diaktifkan lagi. Order tanpa login tidak punya field ini. */
  cashierId?: string;
  cashierName?: string;
  createdAt: number;
  paidAt?: number;
  cancelledAt?: number;
}

export interface StockLog {
  id: string;
  productId: string;
  change: number;
  reason: 'RESTOCK' | 'SALE' | 'NEW_PRODUCT' | 'ADJUSTMENT_ADD' | 'ADJUSTMENT_SUBTRACT';
  orderId?: string;
  createdAt: number;
}

export interface Settings {
  id: string;
  danaQrImage: string;
  /**
   * Payload QRIS hasil decode gambar yang diunggah, untuk membuat QR dinamis
   * bernominal otomatis. undefined = belum pernah dicek (unggahan lama),
   * '' = sudah dicek tapi bukan QRIS valid (fallback gambar asli, nominal
   * diketik manual), string lain = payload QRIS statis yang valid.
   */
  qrisPayload?: string;
  shopName: string;
  lowStockThreshold: number;
  /** Terakhir diubah, untuk sync LWW. Pengaturan lama belum punya field ini (dianggap 0). */
  updatedAt?: number;
}

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  DINE_IN: 'Makan di tempat',
  TAKE_AWAY: 'Bawa pulang',
  DELIVERY: 'Antar',
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  DANA_QR: 'QRIS',
  TUNAI: 'Tunai',
};

export const DRINK_COLORS: { name: string; hex: string }[] = [
  { name: 'Teh pekat', hex: '#7A3E1D' },
  { name: 'Teh susu', hex: '#C99A6B' },
  { name: 'Melati', hex: '#8DB58A' },
  { name: 'Markisa', hex: '#E0B23C' },
  { name: 'Leci', hex: '#D77A7A' },
  { name: 'Telang', hex: '#6E7FC1' },
];
