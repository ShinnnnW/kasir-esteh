import Dexie, { type Table } from 'dexie';
import type { Category, DiscountCode, Order, Product, Settings, StockLog } from '../types';
import { startOfDay, uid } from '../utils/format';
import { defaultMenuImage } from '../assets/menuImages';
import {
  validateStockAdjustment,
  type StockAdjustmentMode,
} from '../utils/stockAdjustment';
import { decodeQrImage, validateQrisPayload } from '../utils/qris';
import { defaultVariantForCategory, variantOption } from '../utils/variant';
import type { OutboxEntry, SyncMetaRecord } from '../sync/types';

class KasirDb extends Dexie {
  categories!: Table<Category, string>;
  products!: Table<Product, string>;
  orders!: Table<Order, string>;
  stockLogs!: Table<StockLog, string>;
  settings!: Table<Settings, string>;
  discountCodes!: Table<DiscountCode, string>;
  syncMeta!: Table<SyncMetaRecord, string>;
  outbox!: Table<OutboxEntry, string>;

  constructor() {
    super('kasir-esteh');
    this.version(1).stores({
      categories: 'id, name',
      products: 'id, name, categoryId',
      orders: 'id, number, status, createdAt',
      stockLogs: 'id, productId, createdAt',
      settings: 'id',
    });
    // v2: semua varian es teh satu kategori "Es teh" (sebelumnya mencar
    // di Teh/Susu/Buah). Kategori lama digabung, yang kosong dihapus.
    this.version(2)
      .stores({
        categories: 'id, name',
        products: 'id, name, categoryId',
        orders: 'id, number, status, createdAt',
        stockLogs: 'id, productId, createdAt',
        settings: 'id',
      })
      .upgrade(async (tx) => {
        const categories = tx.table<Category, string>('categories');
        const products = tx.table<Product, string>('products');
        const cats = await categories.toArray();
        const byName = new Map(cats.map((c) => [c.name.toLowerCase(), c]));
        const lama = ['teh', 'susu', 'buah']
          .map((n) => byName.get(n))
          .filter((c): c is Category => Boolean(c));
        if (lama.length === 0) return;

        let esteh = byName.get('es teh');
        if (!esteh) {
          const teh = byName.get('teh');
          if (teh) {
            await categories.update(teh.id, { name: 'Es teh' });
            esteh = { ...teh, name: 'Es teh' };
          } else {
            esteh = { id: uid(), name: 'Es teh' };
            await categories.add(esteh);
          }
        }
        const lamaIds = new Set(lama.map((c) => c.id));
        await products
          .filter((p) => Boolean(p.categoryId && lamaIds.has(p.categoryId)))
          .modify({ categoryId: esteh.id });
        for (const cat of lama) {
          if (cat.id !== esteh.id) await categories.delete(cat.id);
        }
        const topping = byName.get('topping');
        if (topping) {
          const dipakai = await products.where('categoryId').equals(topping.id).count();
          if (dipakai === 0) await categories.delete(topping.id);
        }
      });
    // v3: kode diskon yang dikelola pemilik di Pengaturan. Tabel baru,
    // data lama tidak disentuh.
    this.version(3).stores({
      categories: 'id, name',
      products: 'id, name, categoryId',
      orders: 'id, number, status, createdAt',
      stockLogs: 'id, productId, createdAt',
      settings: 'id',
      discountCodes: 'id, &code, active',
    });
    // v4: pilihan tambahan per produk (tingkat gula/pedas). Produk lama
    // yang belum punya pilihan diisi dari kategorinya: Es teh -> gula,
    // Mie -> pedas, lainnya tidak ada. Pilihan yang sudah diatur pemilik
    // tidak ditimpa.
    this.version(4)
      .stores({
        categories: 'id, name',
        products: 'id, name, categoryId',
        orders: 'id, number, status, createdAt',
        stockLogs: 'id, productId, createdAt',
        settings: 'id',
        discountCodes: 'id, &code, active',
      })
      .upgrade(async (tx) => {
        const categories = tx.table<Category, string>('categories');
        const products = tx.table<Product, string>('products');
        const catName = new Map((await categories.toArray()).map((c) => [c.id, c.name]));
        await products.toCollection().modify((p) => {
          if (p.variant === undefined) {
            p.variant = defaultVariantForCategory(
              p.categoryId ? catName.get(p.categoryId) : undefined,
            );
          }
        });
      });
    // v5: sync akun. syncMeta menyimpan snapshot tersinkron + cursor per
    // toko, outbox antrean push yang belum terkirim. Data lama utuh.
    this.version(5).stores({
      categories: 'id, name',
      products: 'id, name, categoryId',
      orders: 'id, number, status, createdAt',
      stockLogs: 'id, productId, createdAt',
      settings: 'id',
      discountCodes: 'id, &code, active',
      syncMeta: 'key',
      outbox: 'id, shopKey, createdAt',
    });
  }
}

export const db = new KasirDb();

export const SETTINGS_ID = 'settings';

export const DEFAULT_SETTINGS: Settings = {
  id: SETTINGS_ID,
  danaQrImage: '',
  shopName: 'Es Teh',
  lowStockThreshold: 5,
};

const SEED_CATEGORIES = ['Es teh'];

const SEED_PRODUCTS: {
  name: string;
  price: number;
  stock: number;
  category: string;
  description: string;
  color: string;
}[] = [
  { name: 'Es Teh Manis', price: 5000, stock: 50, category: 'Es teh', description: 'Teh melati manis, gula pasir asli', color: '#7A3E1D' },
  { name: 'Es Teh Lemon', price: 8000, stock: 30, category: 'Es teh', description: 'Teh dengan perasan lemon segar', color: '#E0B23C' },
  { name: 'Es Teh Susu', price: 10000, stock: 25, category: 'Es teh', description: 'Teh pekat dengan susu creamy', color: '#C99A6B' },
  { name: 'Teh Melati', price: 6000, stock: 40, category: 'Es teh', description: 'Seduhan melati wangi, manis ringan', color: '#8DB58A' },
  { name: 'Es Teh Markisa', price: 10000, stock: 20, category: 'Es teh', description: 'Teh dengan sirup markisa asam segar', color: '#E0B23C' },
  { name: 'Es Teh Leci', price: 10000, stock: 4, category: 'Es teh', description: 'Teh leci manis dengan buah leci', color: '#D77A7A' },
];

/** Seed hanya saat database benar-benar kosong pertama kali. */
export async function ensureSeed(): Promise<void> {
  await db.transaction('rw', db.categories, db.products, db.stockLogs, db.settings, async () => {
    const existing = await db.settings.get(SETTINGS_ID);
    if (!existing) {
      await db.settings.put({ ...DEFAULT_SETTINGS });
    }
    const productCount = await db.products.count();
    const categoryCount = await db.categories.count();
    if (productCount > 0 || categoryCount > 0) return;

    const now = Date.now();
    const catIds = new Map<string, string>();
    for (const name of SEED_CATEGORIES) {
      const id = uid();
      catIds.set(name, id);
      await db.categories.add({ id, name });
    }
    for (const seed of SEED_PRODUCTS) {
      const id = uid();
      await db.products.add({
        id,
        name: seed.name,
        price: seed.price,
        stock: seed.stock,
        categoryId: catIds.get(seed.category),
        description: seed.description,
        color: seed.color,
        variant: 'gula',
        imageData: defaultMenuImage(seed.name),
        unit: 'gelas',
        createdAt: now,
        updatedAt: now,
      });
      await db.stockLogs.add({
        id: uid(),
        productId: id,
        change: seed.stock,
        reason: 'NEW_PRODUCT',
        createdAt: now,
      });
    }
  });
  await fillDefaultMenuImages();
  await ensureQrisPayload();
}

/**
 * Membaca ulang gambar QR tersimpan yang payload-nya belum ketemu, supaya
 * QRIS yang dulu gagal terbaca (mis. validator lama terlalu ketat untuk
 * QRIS terbitan acquirer) langsung jadi QR dinamis tanpa unggah ulang.
 * Hasil gagal untuk gambar yang sama tidak dicoba berulang tiap aplikasi
 * dibuka: sidik gambar terakhir yang sudah diperiksa disimpan lokal,
 * dengan nomor versi pembaca supaya perbaikan berikutnya mencoba lagi.
 */
const QRIS_RECHECK_KEY = 'kasir-qris-recheck-v2';

function imageFingerprint(dataUrl: string): string {
  let hash = 5381;
  for (let i = 0; i < dataUrl.length; i++) {
    hash = ((hash << 5) + hash + dataUrl.charCodeAt(i)) >>> 0;
  }
  return `${dataUrl.length}:${hash.toString(36)}`;
}

async function ensureQrisPayload(): Promise<void> {
  try {
    const settings = await db.settings.get(SETTINGS_ID);
    if (!settings || !settings.danaQrImage || settings.qrisPayload) return;
    const fingerprint = imageFingerprint(settings.danaQrImage);
    if (localStorage.getItem(QRIS_RECHECK_KEY) === fingerprint) return;
    const payload = await decodeQrImage(
      settings.danaQrImage,
      (candidate) => validateQrisPayload(candidate) !== null,
    );
    const valid = payload && validateQrisPayload(payload) ? payload.trim() : '';
    await db.settings.update(SETTINGS_ID, { qrisPayload: valid });
    if (!valid) localStorage.setItem(QRIS_RECHECK_KEY, fingerprint);
  } catch {
    // Decode gagal: biarkan fallback gambar asli, aplikasi tetap jalan.
  }
}

const MENU_IMAGES_FLAG = 'kasir-menu-images-v1';

/**
 * Sekali saja: produk lama yang namanya cocok dengan menu bawaan dan belum
 * punya foto diisi ilustrasi menu. Foto yang sudah dipilih pengguna tidak
 * ditimpa, dan kalau foto bawaan dihapus manual tidak akan dipasang lagi.
 */
async function fillDefaultMenuImages(): Promise<void> {
  try {
    if (localStorage.getItem(MENU_IMAGES_FLAG)) return;
    const products = await db.products.toArray();
    for (const product of products) {
      if (product.imageData) continue;
      const image = defaultMenuImage(product.name);
      if (image) {
        await db.products.update(product.id, { imageData: image, updatedAt: Date.now() });
      }
    }
    localStorage.setItem(MENU_IMAGES_FLAG, '1');
  } catch {
    // localStorage tidak tersedia: lewati, aplikasi tetap jalan.
  }
}

/**
 * Nomor order urut per hari: #0001, #0002, ...
 * Harus dipanggil di dalam transaksi rw pada tabel orders supaya tidak ganda.
 */
async function nextOrderNumber(now: number): Promise<string> {
  const from = startOfDay(new Date(now));
  const todays = await db.orders.where('createdAt').aboveOrEqual(from).toArray();
  let max = 0;
  for (const order of todays) {
    const n = parseInt(order.number.replace('#', ''), 10);
    if (!Number.isNaN(n) && n > max) max = n;
  }
  return `#${String(max + 1).padStart(4, '0')}`;
}

export interface CheckoutInput {
  type: Order['type'];
  tableNumber?: number;
  items: { productId: string; qty: number; variantLevel?: string }[];
  discount: number;
  discountCode?: string;
  /** Metode pembayaran; tidak diisi berarti QRIS (jalur lama). */
  paymentMethod?: Order['paymentMethod'];
  /** Uang tunai diterima, wajib >= total untuk TUNAI. */
  cashReceived?: number;
  cashierId?: string;
  cashierName?: string;
}

export class StockError extends Error {
  productName: string;
  remaining: number;
  constructor(productName: string, remaining: number) {
    super(
      `Stok ${productName} tinggal ${remaining}. Kurangi jumlah atau sesuaikan stok di Pengaturan, menu Adj stock.`,
    );
    this.productName = productName;
    this.remaining = remaining;
  }
}

/**
 * Konfirmasi bayar: cek ulang stok, lalu satu transaksi atomik
 * (buat Order PAID snapshot, kurangi stok, StockLog SALE).
 */
export async function confirmPayment(input: CheckoutInput): Promise<Order> {
  return db.transaction('rw', db.products, db.orders, db.stockLogs, async () => {
    const now = Date.now();
    const items: Order['items'] = [];
    let subtotal = 0;
    // Produk yang sama bisa muncul di beberapa baris tingkat gula/pedas:
    // stok dicek dan dikurangi dari total semua barisnya.
    const qtyPerProduct = new Map<string, number>();

    for (const line of input.items) {
      const product = await db.products.get(line.productId);
      if (!product) throw new StockError('produk', 0);
      const totalQty = (qtyPerProduct.get(product.id) ?? 0) + line.qty;
      if (totalQty > product.stock) throw new StockError(product.name, product.stock);
      qtyPerProduct.set(product.id, totalQty);
      items.push({
        productId: product.id,
        name: product.name,
        price: product.price,
        qty: line.qty,
        variant: product.variant,
        variantLevel: product.variant
          ? variantOption(product.variant, line.variantLevel).value
          : undefined,
      });
      subtotal += product.price * line.qty;
    }

    const discount = Math.min(Math.max(0, Math.round(input.discount)), subtotal);
    const total = subtotal - discount;
    const paymentMethod = input.paymentMethod ?? 'DANA_QR';
    let cashReceived: number | undefined;
    let change: number | undefined;
    if (paymentMethod === 'TUNAI') {
      cashReceived = Math.floor(input.cashReceived ?? 0);
      if (!Number.isFinite(cashReceived) || cashReceived < total) {
        throw new Error('Uang diterima kurang dari total. Periksa nominal tunai pembeli.');
      }
      change = cashReceived - total;
    }
    const order: Order = {
      id: uid(),
      number: await nextOrderNumber(now),
      type: input.type,
      tableNumber: input.type === 'DINE_IN' ? input.tableNumber : undefined,
      items,
      subtotal,
      discount,
      discountCode: discount > 0 ? input.discountCode : undefined,
      total,
      paymentMethod,
      cashReceived,
      change,
      status: 'PAID',
      cashierId: input.cashierId,
      cashierName: input.cashierName,
      createdAt: now,
      paidAt: now,
    };
    await db.orders.add(order);

    for (const [productId, totalQty] of qtyPerProduct) {
      const product = await db.products.get(productId);
      if (!product) continue;
      await db.products.update(productId, {
        stock: product.stock - totalQty,
        updatedAt: now,
      });
      await db.stockLogs.add({
        id: uid(),
        productId,
        change: -totalQty,
        reason: 'SALE',
        orderId: order.id,
        createdAt: now,
      });
    }
    return order;
  });
}

/** Batal: catat Order CANCELLED, stok tidak berubah. */
export async function cancelOrder(input: CheckoutInput): Promise<Order> {
  return db.transaction('rw', db.products, db.orders, async () => {
    const now = Date.now();
    const items: Order['items'] = [];
    let subtotal = 0;
    for (const line of input.items) {
      const product = await db.products.get(line.productId);
      if (!product) continue;
      items.push({
        productId: product.id,
        name: product.name,
        price: product.price,
        qty: line.qty,
        variant: product.variant,
        variantLevel: product.variant
          ? variantOption(product.variant, line.variantLevel).value
          : undefined,
      });
      subtotal += product.price * line.qty;
    }
    const discount = Math.min(Math.max(0, Math.round(input.discount)), subtotal);
    const order: Order = {
      id: uid(),
      number: await nextOrderNumber(now),
      type: input.type,
      tableNumber: input.type === 'DINE_IN' ? input.tableNumber : undefined,
      items,
      subtotal,
      discount,
      discountCode: discount > 0 ? input.discountCode : undefined,
      total: subtotal - discount,
      paymentMethod: input.paymentMethod ?? 'DANA_QR',
      status: 'CANCELLED',
      cashierId: input.cashierId,
      cashierName: input.cashierName,
      createdAt: now,
      cancelledAt: now,
    };
    await db.orders.add(order);
    return order;
  });
}

/** Nomor order berikutnya untuk ditampilkan di layar bayar (perkiraan, final saat transaksi). */
export async function peekNextOrderNumber(): Promise<string> {
  return db.transaction('r', db.orders, () => nextOrderNumber(Date.now()));
}

/**
 * Adjustment stok dua arah dari Pengaturan > Adj stock: stok diubah dan
 * StockLog dicatat dalam satu transaksi atomik. Pengurangan yang melebihi
 * stok sekarang ditolak, stok tidak pernah minus.
 */
export async function adjustStock(
  productId: string,
  mode: StockAdjustmentMode,
  qtyRaw: string | number,
): Promise<{ product: Product; finalStock: number; qty: number }> {
  return db.transaction('rw', db.products, db.stockLogs, async () => {
    const product = await db.products.get(productId);
    if (!product) throw new Error('Produk tidak ditemukan. Pilih produk lain.');
    const result = validateStockAdjustment(product.stock, mode, qtyRaw);
    if (!result.ok) throw new Error(result.message);
    const now = Date.now();
    await db.products.update(product.id, { stock: result.finalStock, updatedAt: now });
    await db.stockLogs.add({
      id: uid(),
      productId: product.id,
      change: result.change,
      reason: result.reason,
      createdAt: now,
    });
    return { product, finalStock: result.finalStock, qty: result.qty };
  });
}
