import type {
  Category,
  DiscountCode,
  Product,
  Settings,
  StockLog,
} from '../types';
import type {
  CategoryPayload,
  ChunkEffects,
  DiscountCodePayload,
  IdRemap,
  LocalData,
  OrderPayload,
  OutboxEntry,
  ProductPayload,
  PullChange,
  PushBody,
  Role,
  SettingsPayload,
  StockAdjustmentPayload,
  SyncApi,
  SyncLocalStore,
} from './types';

/**
 * Engine sync offline-first.
 *
 * Cara kerja:
 * - Snapshot tersinkron (hash per entitas + stok produk + cursor) disimpan
 *   di syncMeta per server+toko. Diff lokal terhadap snapshot menentukan
 *   yang di-push; entitas yang hilang dari lokal menjadi tombstone.
 * - Potongan push ditulis dulu ke outbox persisten, lalu dikirim satu per
 *   satu (maks 200 entitas per jenis per request). Yang berhasil dihapus
 *   dari outbox dan snapshotnya diperbarui, jadi kegagalan di tengah tidak
 *   mengunggah ulang yang sudah terkirim.
 * - Setelah push, pull sejak cursor dan terapkan perubahan ke lokal.
 *   Order yang sudah ada tidak ditimpa kecuali nomor tampil final server.
 * - Stok: update produk tidak menimpa stok server. Stok bergerak lewat
 *   order PAID non-historical dan stockAdjustment. Selisih stok lokal yang
 *   tidak terjelaskan order/adjustment belum tersinkron (mis. edit stok
 *   langsung di form produk) menjadi stockAdjustment delta ber-id
 *   deterministik, aman diulang.
 * - Baseline pertama per toko di device ini: pull dulu, cocokkan kategori
 *   per nama, produk per nama, kode diskon per kode, remap id lokal ke id
 *   server supaya seed tidak menggandakan menu. Data lokal yang belum ada
 *   di server diunggah, order lama historical (tidak mengurangi stok
 *   server lagi), stok produk yang cocok mengikuti server.
 * - Foto produk / gambar QR di atas ~600 ribu karakter tidak ikut
 *   tersinkron dan dicatat sebagai peringatan, sync tetap jalan.
 * - Peran CASHIER hanya push order; katalog dan pengaturan hanya ditarik.
 */

export const MAX_IMAGE_CHARS = 600_000;
const CHUNK_SIZE = 200;
const PULL_LIMIT = 500;
// Batas ukuran satu kiriman push: di bawah batas body Vercel
// Functions 4,5 MB (foto produk membuat batch cepat membengkak).
const MAX_PUSH_BYTES = 3_200_000;
export const SETTINGS_ROW_ID = 'settings';

type CategorySnap = { hash: string; name: string; updatedAt: number };
type ProductSnap = ChunkEffects['products'][number];
type CodeSnap = ChunkEffects['discountCodes'][number];

export interface Snapshot {
  version: 1;
  cursor: number;
  baselinePending?: boolean;
  categories: Record<string, CategorySnap>;
  products: Record<string, ProductSnap>;
  discountCodes: Record<string, CodeSnap>;
  /** id order -> nomor tampil terakhir yang diketahui server. */
  orders: Record<string, string>;
  stockAdjustments: Record<string, true>;
  settings: { hash: string; updatedAt: number } | null;
}

function emptySnapshot(): Snapshot {
  return {
    version: 1,
    cursor: 0,
    categories: {},
    products: {},
    discountCodes: {},
    orders: {},
    stockAdjustments: {},
    settings: null,
  };
}

/** Stringify stabil (kunci terurut) untuk hash diff. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'undefined';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(',')}}`;
}

export function hashOf(value: unknown): string {
  const text = stableStringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${hash.toString(36)}`;
}

function categoryHash(c: { id: string; name: string; updatedAt?: number }): string {
  return hashOf({ id: c.id, name: c.name, updatedAt: c.updatedAt ?? 0 });
}

/** Hash produk tanpa stok: stok dilacak terpisah di snapshot. */
function productHash(p: Product): string {
  return hashOf({
    id: p.id,
    name: p.name,
    price: p.price,
    categoryId: p.categoryId,
    description: p.description,
    imageData: p.imageData,
    variant: p.variant,
    color: p.color,
    unit: p.unit,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  });
}

function codeHash(c: DiscountCode): string {
  return hashOf({
    id: c.id,
    code: c.code,
    mode: c.mode,
    value: c.value,
    active: c.active,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  });
}

function settingsHash(s: {
  shopName: string;
  lowStockThreshold: number;
  danaQrImage?: string;
  qrisPayload?: string;
  updatedAt?: number;
}): string {
  return hashOf({
    shopName: s.shopName,
    lowStockThreshold: s.lowStockThreshold,
    danaQrImage: s.danaQrImage ?? '',
    qrisPayload: s.qrisPayload ?? '',
    updatedAt: s.updatedAt ?? 0,
  });
}

function productSnapOf(p: Product, stock: number): ProductSnap {
  return {
    id: p.id,
    hash: productHash(p),
    stock,
    name: p.name,
    price: p.price,
    color: p.color,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    categoryId: p.categoryId,
    description: p.description,
    variant: p.variant,
    unit: p.unit,
  };
}

function codeSnapOf(c: DiscountCode): CodeSnap {
  return {
    id: c.id,
    hash: codeHash(c),
    code: c.code,
    mode: c.mode,
    value: c.value,
    active: c.active,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

/** Peringatan foto/QR terlalu besar dari data lokal saat ini. */
export function computeWarnings(data: LocalData): string[] {
  const warnings: string[] = [];
  for (const product of data.products) {
    if (product.imageData && product.imageData.length > MAX_IMAGE_CHARS) {
      warnings.push(`Foto ${product.name} terlalu besar, tidak ikut tersinkron.`);
    }
  }
  if (data.settings && data.settings.danaQrImage.length > MAX_IMAGE_CHARS) {
    warnings.push(
      'Gambar QRIS terlalu besar, tidak ikut tersinkron. Payload QRIS tetap tersinkron.',
    );
  }
  return warnings;
}

export interface DiffResult {
  chunks: { body: PushBody; effects: ChunkEffects }[];
  entityCount: number;
  /** Adjustment lokal yang sengaja tidak dikirim (produk terhapus dsb). */
  absorbedAdjustmentIds: string[];
}

/**
 * Hitung perubahan lokal terhadap snapshot. Fungsi murni, dipakai engine
 * dan bisa diuji langsung.
 */
export function computeDiff(
  data: LocalData,
  snapshot: Snapshot,
  opts: { deviceId: string; role: Role; historicalOrders: boolean; now: number },
): DiffResult {
  const { deviceId, role, historicalOrders, now } = opts;
  const owner = role === 'OWNER';
  const categories: CategoryPayload[] = [];
  const products: ProductPayload[] = [];
  const discountCodes: DiscountCodePayload[] = [];
  const orders: PushBody['orders'] = [];
  const stockAdjustments: StockAdjustmentPayload[] = [];
  const absorbedAdjustmentIds: string[] = [];
  const effects: ChunkEffects = {
    categories: [],
    products: [],
    discountCodes: [],
    orders: [],
    stockAdjustments: [],
    productStock: {},
    settings: null,
  };
  let settingsPayload: SettingsPayload | null = null;

  const localCategoryIds = new Set(data.categories.map((c) => c.id));
  const localProductIds = new Set(data.products.map((p) => p.id));
  const localCodeIds = new Set(data.discountCodes.map((c) => c.id));

  // Order belum tersinkron + penjualan yang akan mengurangi stok server.
  const unsyncedOrders = data.orders.filter((o) => !(o.id in snapshot.orders));
  const soldQty = new Map<string, number>();
  if (!historicalOrders) {
    for (const order of unsyncedOrders) {
      if (order.status !== 'PAID') continue;
      for (const item of order.items) {
        soldQty.set(item.productId, (soldQty.get(item.productId) ?? 0) + item.qty);
      }
    }
  }

  // Adjustment dari Adj stock yang belum tersinkron.
  const unsyncedAdjustments = data.stockLogs.filter(
    (log) =>
      (log.reason === 'ADJUSTMENT_ADD' || log.reason === 'ADJUSTMENT_SUBTRACT') &&
      !(log.id in snapshot.stockAdjustments),
  );
  const adjustmentDelta = new Map<string, number>();
  if (owner) {
    for (const log of unsyncedAdjustments) {
      if (!localProductIds.has(log.productId)) {
        // Produknya sudah dihapus: adjustment tidak lagi relevan.
        absorbedAdjustmentIds.push(log.id);
        continue;
      }
      stockAdjustments.push({
        id: log.id,
        productId: log.productId,
        delta: log.change,
        createdAt: log.createdAt,
      });
      adjustmentDelta.set(
        log.productId,
        (adjustmentDelta.get(log.productId) ?? 0) + log.change,
      );
    }
  }

  if (owner) {
    for (const category of data.categories) {
      const hash = categoryHash(category);
      if (snapshot.categories[category.id]?.hash !== hash) {
        categories.push({
          id: category.id,
          name: category.name,
          updatedAt: category.updatedAt ?? 0,
        });
        effects.categories.push({
          id: category.id,
          hash,
          name: category.name,
          updatedAt: category.updatedAt ?? 0,
        });
      }
    }
    for (const [id, snap] of Object.entries(snapshot.categories)) {
      if (!localCategoryIds.has(id)) {
        categories.push({ id, name: snap.name, updatedAt: now, deleted: true });
        effects.categories.push({ id, hash: snap.hash, name: snap.name, updatedAt: now, deleted: true });
      }
    }

    for (const product of data.products) {
      const snap = snapshot.products[product.id];
      const hash = productHash(product);
      const sold = soldQty.get(product.id) ?? 0;
      const adj = adjustmentDelta.get(product.id) ?? 0;
      if (!snap) {
        // Produk baru: stok awal adalah stok sebelum order/adjustment yang
        // ikut terkirim, supaya server sampai ke stok lokal yang sama.
        const initialStock = product.stock + sold - adj;
        products.push({
          id: product.id,
          name: product.name,
          price: product.price,
          stock: initialStock,
          categoryId: product.categoryId,
          description: product.description,
          imageData:
            product.imageData && product.imageData.length <= MAX_IMAGE_CHARS
              ? product.imageData
              : undefined,
          variant: product.variant,
          color: product.color,
          unit: product.unit,
          createdAt: product.createdAt,
          updatedAt: product.updatedAt,
        });
        effects.products.push(productSnapOf(product, initialStock));
      } else {
        if (snap.hash !== hash) {
          products.push({
            id: product.id,
            name: product.name,
            price: product.price,
            stock: product.stock,
            categoryId: product.categoryId,
            description: product.description,
            imageData:
              product.imageData && product.imageData.length <= MAX_IMAGE_CHARS
                ? product.imageData
                : undefined,
            variant: product.variant,
            color: product.color,
            unit: product.unit,
            createdAt: product.createdAt,
            updatedAt: product.updatedAt,
          });
          effects.products.push(productSnapOf(product, snap.stock));
        }
        // Selisih stok yang tidak terjelaskan order + adjustment terkirim
        // (mis. edit stok langsung di form produk) menjadi adjustment delta.
        const expected = snap.stock - sold + adj;
        const unexplained = product.stock - expected;
        if (unexplained !== 0) {
          const unsyncedKey = hashOf({
            orders: unsyncedOrders.map((o) => o.id).sort(),
            adjustments: stockAdjustments
              .filter((a) => a.productId === product.id)
              .map((a) => a.id)
              .sort(),
          });
          stockAdjustments.push({
            id: `adj-sync-${product.id}-${snap.stock}-${product.stock}-${unsyncedKey}`,
            productId: product.id,
            delta: unexplained,
            createdAt: now,
          });
        }
      }
    }
    for (const [id, snap] of Object.entries(snapshot.products)) {
      if (!localProductIds.has(id)) {
        products.push({
          id,
          name: snap.name,
          price: snap.price,
          stock: snap.stock,
          categoryId: snap.categoryId,
          description: snap.description,
          variant: snap.variant,
          color: snap.color,
          unit: snap.unit,
          createdAt: snap.createdAt,
          updatedAt: now,
          deleted: true,
        });
        effects.products.push({ ...snap, updatedAt: now, deleted: true });
      }
    }

    for (const code of data.discountCodes) {
      const hash = codeHash(code);
      if (snapshot.discountCodes[code.id]?.hash !== hash) {
        discountCodes.push({
          id: code.id,
          code: code.code,
          mode: code.mode,
          value: code.value,
          active: code.active,
          createdAt: code.createdAt,
          updatedAt: code.updatedAt,
        });
        effects.discountCodes.push(codeSnapOf(code));
      }
    }
    for (const [id, snap] of Object.entries(snapshot.discountCodes)) {
      if (!localCodeIds.has(id)) {
        discountCodes.push({
          id,
          code: snap.code,
          mode: snap.mode,
          value: snap.value,
          active: snap.active,
          createdAt: snap.createdAt,
          updatedAt: now,
          deleted: true,
        });
        effects.discountCodes.push({ ...snap, updatedAt: now, deleted: true });
      }
    }

    if (data.settings) {
      const hash = settingsHash(data.settings);
      if (snapshot.settings?.hash !== hash) {
        settingsPayload = {
          shopName: data.settings.shopName,
          lowStockThreshold: data.settings.lowStockThreshold,
          danaQrImage:
            data.settings.danaQrImage.length <= MAX_IMAGE_CHARS
              ? data.settings.danaQrImage
              : undefined,
          qrisPayload: data.settings.qrisPayload,
          updatedAt: data.settings.updatedAt ?? 0,
        };
        effects.settings = { hash, updatedAt: data.settings.updatedAt ?? 0 };
      }
    }
  }

  for (const order of unsyncedOrders) {
    orders.push(historicalOrders ? { ...order, historical: true } : { ...order });
    effects.orders.push(order.id);
  }
  effects.stockAdjustments = stockAdjustments.map((a) => a.id);

  // Potong per 200 entitas per jenis. Katalog (kategori/produk/kode/
  // settings) dikirim pada potongan-potongan awal, order dan adjustment
  // sesudahnya, supaya order tidak mendahului produk barunya.
  const catalogChunks = Math.max(
    Math.ceil(categories.length / CHUNK_SIZE),
    Math.ceil(products.length / CHUNK_SIZE),
    Math.ceil(discountCodes.length / CHUNK_SIZE),
    settingsPayload ? 1 : 0,
  );
  const orderChunks = Math.max(
    Math.ceil(orders.length / CHUNK_SIZE),
    Math.ceil(stockAdjustments.length / CHUNK_SIZE),
  );
  const chunks: DiffResult['chunks'] = [];
  const sliceAt = <T,>(arr: T[], i: number) =>
    arr.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);

  // Stok server perkiraan berjalan, untuk efek snapshot tiap potongan.
  const predictedStock = new Map<string, number>();
  for (const [id, snap] of Object.entries(snapshot.products)) {
    predictedStock.set(id, snap.stock);
  }
  const initialStockById = new Map<string, number>();
  for (const payload of products) {
    if (!payload.deleted && !snapshot.products[payload.id]) {
      initialStockById.set(payload.id, payload.stock);
    }
  }

  for (let i = 0; i < catalogChunks; i++) {
    const chunkProducts = sliceAt(products, i);
    const productStock: Record<string, number> = {};
    for (const payload of chunkProducts) {
      if (payload.deleted) continue;
      const initial = initialStockById.get(payload.id);
      if (initial !== undefined) predictedStock.set(payload.id, initial);
      const predicted = predictedStock.get(payload.id);
      if (predicted !== undefined) productStock[payload.id] = predicted;
    }
    chunks.push({
      body: {
        deviceId,
        categories: sliceAt(categories, i),
        products: chunkProducts,
        discountCodes: sliceAt(discountCodes, i),
        orders: [],
        stockAdjustments: [],
        settings: i === 0 ? settingsPayload : null,
      },
      effects: {
        categories: sliceAt(effects.categories, i),
        products: sliceAt(effects.products, i),
        discountCodes: sliceAt(effects.discountCodes, i),
        orders: [],
        stockAdjustments: [],
        productStock,
        settings: i === 0 ? effects.settings : null,
      },
    });
  }

  for (let i = 0; i < orderChunks; i++) {
    const chunkOrders = sliceAt(orders, i);
    const chunkAdjustments = sliceAt(stockAdjustments, i);
    const productStock: Record<string, number> = {};
    if (!historicalOrders) {
      for (const order of chunkOrders) {
        if (order.status !== 'PAID') continue;
        for (const item of order.items) {
          const current = predictedStock.get(item.productId);
          if (current !== undefined) {
            predictedStock.set(item.productId, current - item.qty);
          }
        }
      }
    }
    for (const adjustment of chunkAdjustments) {
      const current = predictedStock.get(adjustment.productId);
      if (current !== undefined) {
        predictedStock.set(adjustment.productId, current + adjustment.delta);
      }
    }
    const touched = new Set<string>();
    for (const order of chunkOrders) {
      for (const item of order.items) touched.add(item.productId);
    }
    for (const adjustment of chunkAdjustments) touched.add(adjustment.productId);
    for (const productId of touched) {
      const predicted = predictedStock.get(productId);
      if (predicted !== undefined && snapshot.products[productId]) {
        productStock[productId] = predicted;
      } else if (predicted !== undefined && initialStockById.has(productId)) {
        productStock[productId] = predicted;
      }
    }
    chunks.push({
      body: {
        deviceId,
        categories: [],
        products: [],
        discountCodes: [],
        orders: chunkOrders,
        stockAdjustments: chunkAdjustments,
        settings: null,
      },
      effects: {
        categories: [],
        products: [],
        discountCodes: [],
        orders: sliceAt(effects.orders, i),
        stockAdjustments: sliceAt(effects.stockAdjustments, i),
        productStock,
        settings: null,
      },
    });
  }

  return {
    chunks: splitChunksByBytes(chunks),
    entityCount:
      categories.length +
      products.length +
      discountCodes.length +
      orders.length +
      stockAdjustments.length +
      (settingsPayload ? 1 : 0),
    absorbedAdjustmentIds,
  };
}

type Chunk = { body: PushBody; effects: ChunkEffects };

/**
 * Pecah chunk push yang JSON-nya melebihi MAX_PUSH_BYTES menjadi
 * beberapa kiriman lebih kecil, membelah array entitas terbesar dan
 * effects pasangannya di titik yang sama. Settings hanya ikut potongan
 * pertama. Chunk satu entitas yang tetap besar dibiarkan (foto sudah
 * dibatasi MAX_IMAGE_CHARS, jadi tidak akan melewati batas platform).
 */
function splitChunksByBytes(chunks: Chunk[]): Chunk[] {
  const out: Chunk[] = [];
  const kinds = [
    'categories',
    'products',
    'discountCodes',
    'orders',
    'stockAdjustments',
  ] as const;
  const split = (chunk: Chunk): void => {
    const size = JSON.stringify(chunk.body).length;
    const total = kinds.reduce((sum, k) => sum + chunk.body[k].length, 0);
    if (size <= MAX_PUSH_BYTES || total <= 1) {
      out.push(chunk);
      return;
    }
    const kind = kinds.reduce((a, b) =>
      chunk.body[a].length >= chunk.body[b].length ? a : b,
    );
    const half = Math.ceil(chunk.body[kind].length / 2);
    const first: Chunk = {
      body: { ...chunk.body, [kind]: chunk.body[kind].slice(0, half) },
      effects: { ...chunk.effects, [kind]: chunk.effects[kind].slice(0, half) },
    };
    const second: Chunk = {
      body: {
        ...chunk.body,
        [kind]: chunk.body[kind].slice(half),
        settings: null,
      },
      effects: {
        ...chunk.effects,
        [kind]: chunk.effects[kind].slice(half),
        settings: null,
      },
    };
    split(first);
    split(second);
  };
  for (const chunk of chunks) split(chunk);
  return out;
}

function applyEffects(snapshot: Snapshot, effects: ChunkEffects): void {
  for (const entry of effects.categories) {
    if (entry.deleted) delete snapshot.categories[entry.id];
    else snapshot.categories[entry.id] = { hash: entry.hash, name: entry.name, updatedAt: entry.updatedAt };
  }
  for (const entry of effects.products) {
    if (entry.deleted) delete snapshot.products[entry.id];
    else snapshot.products[entry.id] = entry;
  }
  for (const entry of effects.discountCodes) {
    if (entry.deleted) delete snapshot.discountCodes[entry.id];
    else snapshot.discountCodes[entry.id] = entry;
  }
  for (const id of effects.orders) {
    if (!(id in snapshot.orders)) snapshot.orders[id] = '';
  }
  for (const id of effects.stockAdjustments) {
    snapshot.stockAdjustments[id] = true;
  }
  for (const [productId, stock] of Object.entries(effects.productStock)) {
    const snap = snapshot.products[productId];
    if (snap) snap.stock = stock;
  }
  if (effects.settings) snapshot.settings = effects.settings;
}

export interface SyncResult {
  warnings: string[];
  pushedEntities: number;
  pulledChanges: number;
  cursor: number;
}

export class SyncEngine {
  private readonly store: SyncLocalStore;
  private readonly api: SyncApi;
  private readonly deviceId: string;
  private readonly now: () => number;

  constructor(opts: {
    store: SyncLocalStore;
    api: SyncApi;
    deviceId: string;
    now?: () => number;
  }) {
    this.store = opts.store;
    this.api = opts.api;
    this.deviceId = opts.deviceId;
    this.now = opts.now ?? (() => Date.now());
  }

  private snapshotKey(shopKey: string): string {
    return `snapshot:${shopKey}`;
  }

  async loadSnapshot(shopKey: string): Promise<Snapshot | null> {
    const raw = await this.store.getMeta(this.snapshotKey(shopKey));
    if (!raw || typeof raw !== 'object') return null;
    return raw as Snapshot;
  }

  private async saveSnapshot(shopKey: string, snapshot: Snapshot): Promise<void> {
    await this.store.setMeta(this.snapshotKey(shopKey), snapshot);
  }

  /** Jumlah entitas menunggu di outbox persisten. */
  async pendingCount(shopKey: string): Promise<number> {
    const entries = await this.store.outboxList(shopKey);
    return entries.reduce(
      (sum, e) =>
        sum +
        e.body.categories.length +
        e.body.products.length +
        e.body.discountCodes.length +
        e.body.orders.length +
        e.body.stockAdjustments.length +
        (e.body.settings ? 1 : 0),
      0,
    );
  }

  async sync(shopKey: string, role: Role): Promise<SyncResult> {
    let snapshot = await this.loadSnapshot(shopKey);
    let pulledChanges = 0;

    if (!snapshot) {
      const baseline = await this.runBaselinePull(shopKey);
      snapshot = baseline.snapshot;
      pulledChanges += baseline.pulledChanges;
    }

    const historicalOrders = Boolean(snapshot.baselinePending);
    const data = await this.store.load();
    const diff = computeDiff(data, snapshot, {
      deviceId: this.deviceId,
      role,
      historicalOrders,
      now: this.now(),
    });
    for (const id of diff.absorbedAdjustmentIds) {
      snapshot.stockAdjustments[id] = true;
    }
    if (diff.absorbedAdjustmentIds.length > 0) {
      await this.saveSnapshot(shopKey, snapshot);
    }

    await this.pushChunks(shopKey, snapshot, diff, data);
    pulledChanges += await this.pullAndApply(shopKey, snapshot);

    if (snapshot.baselinePending) {
      snapshot.baselinePending = false;
      await this.saveSnapshot(shopKey, snapshot);
    }
    await this.store.setMeta(`lastSyncAt:${shopKey}`, this.now());

    const fresh = await this.store.load();
    return {
      warnings: computeWarnings(fresh),
      pushedEntities: diff.entityCount,
      pulledChanges,
      cursor: snapshot.cursor,
    };
  }

  private async pushChunks(
    shopKey: string,
    snapshot: Snapshot,
    diff: DiffResult,
    data: LocalData,
  ): Promise<void> {
    await this.store.outboxClear(shopKey);
    const entries: OutboxEntry[] = diff.chunks.map((chunk, index) => ({
      id: `outbox-${shopKey}-${this.now()}-${index}`,
      shopKey,
      createdAt: this.now() + index,
      body: chunk.body,
      effects: chunk.effects,
    }));
    for (const entry of entries) await this.store.outboxAdd(entry);

    const localOrders = new Map(data.orders.map((o) => [o.id, o]));
    for (const entry of entries) {
      const response = await this.api.push(entry.body);
      applyEffects(snapshot, entry.effects);
      // Nomor tampil final dari server diterapkan ke order lokal.
      for (const [orderId, number] of Object.entries(response.orderNumbers ?? {})) {
        snapshot.orders[orderId] = number;
        const local = localOrders.get(orderId);
        if (local && local.number !== number) {
          const updated = { ...local, number };
          localOrders.set(orderId, updated);
          await this.store.putOrder(updated);
        }
      }
      await this.saveSnapshot(shopKey, snapshot);
      await this.store.outboxRemove(entry.id);
    }
  }

  private async pullAndApply(shopKey: string, snapshot: Snapshot): Promise<number> {
    let total = 0;
    for (;;) {
      const response = await this.api.pull(snapshot.cursor, PULL_LIMIT);
      const data = await this.store.load();
      await this.applyChanges(response.changes, data, snapshot);
      total += response.changes.length;
      const advanced = response.cursor > snapshot.cursor;
      snapshot.cursor = Math.max(snapshot.cursor, response.cursor);
      await this.saveSnapshot(shopKey, snapshot);
      if (!response.hasMore) break;
      if (!advanced && response.changes.length === 0) break;
    }
    return total;
  }

  /**
   * Terapkan perubahan pull ke lokal + snapshot. Entitas lokal yang sedang
   * kotor (berubah tapi belum terkirim) dan lebih baru dari payload tidak
   * ditimpa; perubahan itu akan terkirim pada push berikutnya.
   */
  private async applyChanges(
    changes: PullChange[],
    data: LocalData,
    snapshot: Snapshot,
  ): Promise<void> {
    const categories = new Map(data.categories.map((c) => [c.id, c]));
    const products = new Map(data.products.map((p) => [p.id, p]));
    const codes = new Map(data.discountCodes.map((c) => [c.id, c]));
    const orders = new Map(data.orders.map((o) => [o.id, o]));
    const stockLogIds = new Set(data.stockLogs.map((l) => l.id));
    let settings = data.settings;

    for (const change of changes) {
      const deleted = Boolean(change.deleted);
      if (change.entityType === 'category') {
        const payload = change.payload as CategoryPayload;
        if (deleted) {
          if (categories.has(change.entityId)) {
            await this.store.deleteCategory(change.entityId);
            categories.delete(change.entityId);
            // Produk yang memakai kategori ini dilepas kategorinya.
            for (const product of products.values()) {
              if (product.categoryId === change.entityId) {
                const updated = { ...product, categoryId: undefined };
                products.set(product.id, updated);
                await this.store.putProduct(updated);
                const snap = snapshot.products[product.id];
                if (snap) snap.hash = productHash(updated);
              }
            }
          }
          delete snapshot.categories[change.entityId];
        } else {
          const local = categories.get(payload.id);
          const dirty =
            local && snapshot.categories[payload.id]?.hash !== categoryHash(local);
          if (dirty && (local.updatedAt ?? 0) > payload.updatedAt) continue;
          const applied: Category = {
            id: payload.id,
            name: payload.name,
            updatedAt: payload.updatedAt,
          };
          categories.set(applied.id, applied);
          await this.store.putCategory(applied);
          snapshot.categories[applied.id] = {
            hash: categoryHash(applied),
            name: applied.name,
            updatedAt: payload.updatedAt,
          };
        }
      } else if (change.entityType === 'product') {
        const payload = change.payload as ProductPayload;
        if (deleted || payload.deleted) {
          if (products.has(change.entityId)) {
            await this.store.deleteProduct(change.entityId);
            products.delete(change.entityId);
          }
          delete snapshot.products[change.entityId];
        } else {
          const local = products.get(payload.id);
          const dirty =
            local && snapshot.products[payload.id]?.hash !== productHash(local);
          if (dirty && local.updatedAt > payload.updatedAt) continue;
          const applied: Product = {
            id: payload.id,
            name: payload.name,
            price: payload.price,
            stock: payload.stock,
            categoryId: payload.categoryId,
            description: payload.description,
            // Foto lokal yang terlalu besar tidak ikut tersinkron, jadi
            // payload tanpa foto tidak boleh menghapusnya di device ini.
            imageData:
              payload.imageData ||
              (local?.imageData && local.imageData.length > MAX_IMAGE_CHARS
                ? local.imageData
                : undefined),
            variant: payload.variant,
            color: payload.color,
            unit: payload.unit,
            createdAt: payload.createdAt,
            updatedAt: payload.updatedAt,
          };
          products.set(applied.id, applied);
          await this.store.putProduct(applied);
          snapshot.products[applied.id] = productSnapOf(applied, payload.stock);
        }
      } else if (change.entityType === 'discountCode') {
        const payload = change.payload as DiscountCodePayload;
        if (deleted || payload.deleted) {
          if (codes.has(change.entityId)) {
            await this.store.deleteDiscountCode(change.entityId);
            codes.delete(change.entityId);
          }
          delete snapshot.discountCodes[change.entityId];
        } else {
          const local = codes.get(payload.id);
          const dirty = local && snapshot.discountCodes[payload.id]?.hash !== codeHash(local);
          if (dirty && local.updatedAt > payload.updatedAt) continue;
          const applied: DiscountCode = {
            id: payload.id,
            code: payload.code,
            mode: payload.mode,
            value: payload.value,
            active: payload.active,
            createdAt: payload.createdAt,
            updatedAt: payload.updatedAt,
          };
          codes.set(applied.id, applied);
          await this.store.putDiscountCode(applied);
          snapshot.discountCodes[applied.id] = codeSnapOf(applied);
        }
      } else if (change.entityType === 'order') {
        const payload = { ...(change.payload as OrderPayload) };
        delete payload.historical;
        const local = orders.get(payload.id);
        if (!local) {
          orders.set(payload.id, payload);
          await this.store.putOrder(payload);
        } else if (local.number !== payload.number) {
          const updated = { ...local, number: payload.number };
          orders.set(payload.id, updated);
          await this.store.putOrder(updated);
        }
        snapshot.orders[payload.id] = payload.number;
      } else if (change.entityType === 'settings') {
        const payload = change.payload as SettingsPayload;
        const localUpdatedAt = settings?.updatedAt ?? 0;
        const dirty =
          settings && snapshot.settings?.hash !== settingsHash(settings);
        if (dirty && localUpdatedAt > payload.updatedAt) continue;
        const applied: Settings = {
          id: SETTINGS_ROW_ID,
          shopName: payload.shopName,
          lowStockThreshold: payload.lowStockThreshold,
          danaQrImage:
            payload.danaQrImage ||
            (settings && settings.danaQrImage.length > MAX_IMAGE_CHARS
              ? settings.danaQrImage
              : ''),
          qrisPayload: payload.qrisPayload,
          updatedAt: payload.updatedAt,
        };
        settings = applied;
        await this.store.putSettings(applied);
        snapshot.settings = { hash: settingsHash(applied), updatedAt: payload.updatedAt };
      } else if (change.entityType === 'stockAdjustment') {
        const payload = change.payload as StockAdjustmentPayload;
        if (!stockLogIds.has(payload.id)) {
          const log: StockLog = {
            id: payload.id,
            productId: payload.productId,
            change: payload.delta,
            reason: payload.delta >= 0 ? 'ADJUSTMENT_ADD' : 'ADJUSTMENT_SUBTRACT',
            createdAt: payload.createdAt,
          };
          stockLogIds.add(payload.id);
          await this.store.putStockLog(log);
        }
        // Stok tidak diubah di sini: perubahan produk membawa stok final.
        snapshot.stockAdjustments[payload.id] = true;
      }
    }
  }

  /**
   * Baseline: pull seluruh isi server, remap id lokal yang cocok per
   * nama/kode ke id server, terapkan keadaan server, lalu snapshot awal
   * dengan baselinePending supaya order lokal terkirim historical.
   */
  private async runBaselinePull(
    shopKey: string,
  ): Promise<{ snapshot: Snapshot; pulledChanges: number }> {
    const serverCategories = new Map<string, CategoryPayload>();
    const serverProducts = new Map<string, ProductPayload>();
    const serverCodes = new Map<string, DiscountCodePayload>();
    const serverOrders = new Map<string, OrderPayload>();
    const serverAdjustments = new Map<string, StockAdjustmentPayload>();
    let serverSettings: SettingsPayload | null = null;
    let cursor = 0;
    let pulledChanges = 0;

    for (;;) {
      const response = await this.api.pull(cursor, PULL_LIMIT);
      pulledChanges += response.changes.length;
      for (const change of response.changes) {
        const deleted = Boolean(change.deleted);
        if (change.entityType === 'category') {
          const payload = change.payload as CategoryPayload;
          if (deleted || payload.deleted) serverCategories.delete(change.entityId);
          else serverCategories.set(payload.id, payload);
        } else if (change.entityType === 'product') {
          const payload = change.payload as ProductPayload;
          if (deleted || payload.deleted) serverProducts.delete(change.entityId);
          else serverProducts.set(payload.id, payload);
        } else if (change.entityType === 'discountCode') {
          const payload = change.payload as DiscountCodePayload;
          if (deleted || payload.deleted) serverCodes.delete(change.entityId);
          else serverCodes.set(payload.id, payload);
        } else if (change.entityType === 'order') {
          const payload = change.payload as OrderPayload;
          serverOrders.set(payload.id, payload);
        } else if (change.entityType === 'settings') {
          serverSettings = deleted ? null : (change.payload as SettingsPayload);
        } else if (change.entityType === 'stockAdjustment') {
          const payload = change.payload as StockAdjustmentPayload;
          serverAdjustments.set(payload.id, payload);
        }
      }
      const advanced = response.cursor > cursor;
      cursor = Math.max(cursor, response.cursor);
      if (!response.hasMore) break;
      if (!advanced && response.changes.length === 0) break;
    }

    const local = await this.store.load();
    const remap: IdRemap = {
      categories: new Map(),
      products: new Map(),
      discountCodes: new Map(),
    };
    const norm = (name: string) => name.trim().toLowerCase();
    const serverCategoryByName = new Map(
      [...serverCategories.values()].map((c) => [norm(c.name), c]),
    );
    for (const category of local.categories) {
      if (serverCategories.has(category.id)) continue;
      const match = serverCategoryByName.get(norm(category.name));
      if (match) remap.categories.set(category.id, match.id);
    }
    const serverProductByName = new Map(
      [...serverProducts.values()].map((p) => [norm(p.name), p]),
    );
    for (const product of local.products) {
      if (serverProducts.has(product.id)) continue;
      const match = serverProductByName.get(norm(product.name));
      if (match) remap.products.set(product.id, match.id);
    }
    const serverCodeByCode = new Map(
      [...serverCodes.values()].map((c) => [c.code.trim().toUpperCase(), c]),
    );
    for (const code of local.discountCodes) {
      if (serverCodes.has(code.id)) continue;
      const match = serverCodeByCode.get(code.code.trim().toUpperCase());
      if (match) remap.discountCodes.set(code.id, match.id);
    }
    if (remap.categories.size || remap.products.size || remap.discountCodes.size) {
      await this.store.remapIds(remap);
    }

    const afterRemap = await this.store.load();
    const localProducts = new Map(afterRemap.products.map((p) => [p.id, p]));
    const localOrders = new Map(afterRemap.orders.map((o) => [o.id, o]));
    const localLogIds = new Set(afterRemap.stockLogs.map((l) => l.id));
    const snapshot = emptySnapshot();
    snapshot.cursor = cursor;
    snapshot.baselinePending = true;

    for (const payload of serverCategories.values()) {
      const applied: Category = {
        id: payload.id,
        name: payload.name,
        updatedAt: payload.updatedAt,
      };
      await this.store.putCategory(applied);
      snapshot.categories[applied.id] = {
        hash: categoryHash(applied),
        name: applied.name,
        updatedAt: payload.updatedAt,
      };
    }
    for (const payload of serverProducts.values()) {
      const localProduct = localProducts.get(payload.id);
      const applied: Product = {
        id: payload.id,
        name: payload.name,
        price: payload.price,
        stock: payload.stock,
        categoryId: payload.categoryId,
        description: payload.description,
        // Foto lokal (mis. ilustrasi seed) dipertahankan bila server tidak
        // punya foto, supaya menu tidak kehilangan gambar di device ini.
        imageData: payload.imageData || localProduct?.imageData,
        variant: payload.variant,
        color: payload.color,
        unit: payload.unit,
        createdAt: payload.createdAt,
        updatedAt: payload.updatedAt,
      };
      await this.store.putProduct(applied);
      snapshot.products[applied.id] = productSnapOf(applied, payload.stock);
    }
    for (const payload of serverCodes.values()) {
      const applied: DiscountCode = {
        id: payload.id,
        code: payload.code,
        mode: payload.mode,
        value: payload.value,
        active: payload.active,
        createdAt: payload.createdAt,
        updatedAt: payload.updatedAt,
      };
      await this.store.putDiscountCode(applied);
      snapshot.discountCodes[applied.id] = codeSnapOf(applied);
    }
    for (const payload of serverOrders.values()) {
      const order = { ...payload };
      delete order.historical;
      const existing = localOrders.get(order.id);
      if (!existing) await this.store.putOrder(order);
      else if (existing.number !== order.number) {
        await this.store.putOrder({ ...existing, number: order.number });
      }
      snapshot.orders[order.id] = order.number;
    }
    for (const payload of serverAdjustments.values()) {
      if (!localLogIds.has(payload.id)) {
        await this.store.putStockLog({
          id: payload.id,
          productId: payload.productId,
          change: payload.delta,
          reason: payload.delta >= 0 ? 'ADJUSTMENT_ADD' : 'ADJUSTMENT_SUBTRACT',
          createdAt: payload.createdAt,
        });
      }
      snapshot.stockAdjustments[payload.id] = true;
    }
    // Adjustment lokal lama sudah tercermin di stok lokal yang digantikan
    // stok server / stok awal produk, jadi tidak dikirim ulang.
    for (const log of afterRemap.stockLogs) {
      if (log.reason === 'ADJUSTMENT_ADD' || log.reason === 'ADJUSTMENT_SUBTRACT') {
        snapshot.stockAdjustments[log.id] = true;
      }
    }

    const localSettings = afterRemap.settings;
    if (serverSettings) {
      if ((localSettings?.updatedAt ?? 0) > serverSettings.updatedAt) {
        // Pengaturan lokal lebih baru: biarkan, diff akan mengirimnya.
        snapshot.settings = {
          hash: settingsHash({
            shopName: serverSettings.shopName,
            lowStockThreshold: serverSettings.lowStockThreshold,
            danaQrImage: serverSettings.danaQrImage ?? '',
            qrisPayload: serverSettings.qrisPayload,
            updatedAt: serverSettings.updatedAt,
          }),
          updatedAt: serverSettings.updatedAt,
        };
      } else {
        const applied: Settings = {
          id: SETTINGS_ROW_ID,
          shopName: serverSettings.shopName,
          lowStockThreshold: serverSettings.lowStockThreshold,
          danaQrImage:
            serverSettings.danaQrImage || localSettings?.danaQrImage || '',
          qrisPayload: serverSettings.qrisPayload ?? localSettings?.qrisPayload,
          updatedAt: serverSettings.updatedAt,
        };
        await this.store.putSettings(applied);
        snapshot.settings = {
          hash: settingsHash(applied),
          updatedAt: serverSettings.updatedAt,
        };
      }
    }

    await this.saveSnapshot(shopKey, snapshot);
    return { snapshot, pulledChanges };
  }
}
