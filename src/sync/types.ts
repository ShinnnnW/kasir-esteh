import type {
  Category,
  DiscountCode,
  Order,
  Product,
  Settings,
  StockLog,
} from '../types';

/**
 * Tipe kontrak API sync + antarmuka penyimpanan lokal engine.
 * Engine tidak mengimpor Dexie supaya logikanya bisa diuji dengan
 * penyimpanan in-memory; adapter Dexie ada di dexieStore.ts.
 */

export type Role = 'OWNER' | 'CASHIER';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  mustChangePassword?: boolean;
}

export interface Shop {
  id: string;
  name: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken?: string;
  user: AuthUser;
  shop: Shop;
}

export interface CategoryPayload {
  id: string;
  name: string;
  updatedAt: number;
  deleted?: boolean;
}

export interface ProductPayload {
  id: string;
  name: string;
  price: number;
  stock: number;
  categoryId?: string;
  description?: string;
  imageData?: string;
  variant?: Product['variant'];
  color: string;
  unit?: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface DiscountCodePayload {
  id: string;
  code: string;
  mode: DiscountCode['mode'];
  value: number;
  active: boolean;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export type OrderPayload = Order & { historical?: boolean };

export interface StockAdjustmentPayload {
  id: string;
  productId: string;
  delta: number;
  createdAt: number;
}

export interface SettingsPayload {
  shopName: string;
  lowStockThreshold: number;
  /** Dihilangkan bila gambar QR terlalu besar untuk disinkronkan. */
  danaQrImage?: string;
  qrisPayload?: string;
  updatedAt: number;
}

export interface PushBody {
  deviceId: string;
  categories: CategoryPayload[];
  products: ProductPayload[];
  discountCodes: DiscountCodePayload[];
  orders: OrderPayload[];
  stockAdjustments: StockAdjustmentPayload[];
  settings: SettingsPayload | null;
}

export interface PushResponse {
  cursor: number;
  orderNumbers: Record<string, string>;
}

export type EntityType =
  | 'category'
  | 'product'
  | 'discountCode'
  | 'order'
  | 'settings'
  | 'stockAdjustment';

export interface PullChange {
  seq: number;
  entityType: EntityType;
  entityId: string;
  payload: unknown;
  deleted?: boolean;
}

export interface PullResponse {
  changes: PullChange[];
  cursor: number;
  hasMore: boolean;
}

/** Klien API yang dipakai engine; implementasi asli di api.ts. */
export interface SyncApi {
  push(body: PushBody): Promise<PushResponse>;
  pull(since: number, limit: number): Promise<PullResponse>;
}

export interface LocalData {
  categories: Category[];
  products: Product[];
  discountCodes: DiscountCode[];
  orders: Order[];
  stockLogs: StockLog[];
  settings: Settings | null;
}

export interface IdRemap {
  categories: Map<string, string>;
  products: Map<string, string>;
  discountCodes: Map<string, string>;
}

/** Efek snapshot yang diterapkan setelah satu potongan push berhasil. */
export interface ChunkEffects {
  categories: { id: string; hash: string; name: string; updatedAt: number; deleted?: boolean }[];
  products: {
    id: string;
    hash: string;
    stock: number;
    name: string;
    price: number;
    color: string;
    createdAt: number;
    updatedAt: number;
    categoryId?: string;
    description?: string;
    variant?: Product['variant'];
    unit?: string;
    deleted?: boolean;
  }[];
  discountCodes: {
    id: string;
    hash: string;
    code: string;
    mode: DiscountCode['mode'];
    value: number;
    active: boolean;
    createdAt: number;
    updatedAt: number;
    deleted?: boolean;
  }[];
  orders: string[];
  stockAdjustments: string[];
  /**
   * Stok server yang diperkirakan setelah potongan ini (order PAID dan
   * adjustment mengurangi/menambah stok). Menjaga snapshot tetap benar
   * bila pull setelah push gagal, supaya tidak ada adjustment dobel.
   */
  productStock: Record<string, number>;
  settings: { hash: string; updatedAt: number } | null;
}

export interface OutboxEntry {
  id: string;
  shopKey: string;
  createdAt: number;
  body: PushBody;
  effects: ChunkEffects;
}

export interface SyncMetaRecord {
  key: string;
  value: unknown;
}

/**
 * Penyimpanan lokal yang dibutuhkan engine. Implementasi produksi memakai
 * Dexie (dexieStore.ts), uji memakai in-memory.
 */
export interface SyncLocalStore {
  load(): Promise<LocalData>;
  putCategory(category: Category): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  putProduct(product: Product): Promise<void>;
  deleteProduct(id: string): Promise<void>;
  putDiscountCode(code: DiscountCode): Promise<void>;
  deleteDiscountCode(id: string): Promise<void>;
  putOrder(order: Order): Promise<void>;
  putStockLog(log: StockLog): Promise<void>;
  putSettings(settings: Settings): Promise<void>;
  /** Ganti id lokal menjadi id server di semua tabel yang merujuknya. */
  remapIds(remap: IdRemap): Promise<void>;
  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;
  outboxAdd(entry: OutboxEntry): Promise<void>;
  outboxList(shopKey: string): Promise<OutboxEntry[]>;
  outboxRemove(id: string): Promise<void>;
  outboxClear(shopKey: string): Promise<void>;
}

export type SyncStatus = 'tersinkron' | 'menunggu' | 'offline' | 'gagal' | 'belum-login';
