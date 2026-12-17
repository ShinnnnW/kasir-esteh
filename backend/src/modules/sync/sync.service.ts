import { createHash } from 'node:crypto';
import { Prisma, type Role } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';

/**
 * Sinkronisasi antar-device (web Vercel + APK), satu toko.
 *
 * Semantik yang dijaga di sini:
 * - Semua data terikat shopId user login; id entitas dari klien unik per
 *   toko, jadi tidak ada jalan mengakses toko lain.
 * - Kategori/produk/kode diskon/settings: last-write-wins (LWW) memakai
 *   updatedAt klien (ms). Seri persis dipecahkan deterministik dengan
 *   hash SHA-256 JSON payload: hanya diterapkan bila hash masuk lebih
 *   besar dari hash tersimpan, supaya semua device konvergen ke pemenang
 *   yang sama. Hapus adalah tombstone deleted=true yang ikut LWW.
 * - Stok produk otoritatif di server: stok awal dari klien saat produk
 *   pertama dibuat; sesudah itu update produk tidak menimpa stok. Stok
 *   hanya berubah lewat order PAID non-historical dan stockAdjustment,
 *   dan tidak pernah di bawah 0. Payload produk di change log/pull
 *   selalu memuat stok server terkini.
 * - Order append-only dan idempotent per id: push ulang tidak dobel dan
 *   tidak mengurangi stok dua kali. Satu-satunya transisi yang diterima
 *   sesudah order tersimpan adalah PAID -> CANCELLED (pembatalan sesudah
 *   tersync), yang mengembalikan stok bila dulu sempat dikurangi;
 *   CANCELLED -> PAID tidak pernah diterima.
 * - Nomor tampil order ditetapkan server per toko per tanggal
 *   (Asia/Jakarta, dari createdAt klien): order historical mempertahankan
 *   nomor klien dan menaikkan counter tanggal itu minimal sampai angka
 *   tersebut; order non-historical selalu diberi nomor urut berikutnya
 *   dari counter, apa pun nomor kliennya, supaya dua device offline
 *   tidak tabrakan nomor.
 * - Setiap perubahan yang diterima dicatat ke sync_changes; seq-nya
 *   adalah kursor pull. Perubahan stok dicatat sesudah order/adjustment
 *   penyebabnya, dengan stok absolut terkini, supaya klien yang
 *   menerapkan change log berurutan berakhir di stok yang benar.
 */

type Tx = Prisma.TransactionClient;
type JsonObject = Record<string, unknown>;

// Bentuk entitas dari klien (sudah divalidasi zod di sync.routes).
// Field tambahan di luar kontrak dipertahankan apa adanya di payload.
export interface LwwEntityInput {
  id: string;
  updatedAt: number;
  deleted?: boolean;
  [key: string]: unknown;
}

export interface ProductInput extends LwwEntityInput {
  stock: number;
}

export interface SettingsInput {
  updatedAt: number;
  [key: string]: unknown;
}

export interface StockAdjustmentInput {
  id: string;
  productId: string;
  delta: number;
  createdAt: number | string;
  [key: string]: unknown;
}

export interface OrderItemInput {
  productId: string;
  qty: number;
  [key: string]: unknown;
}

export interface OrderInput {
  id: string;
  number: string;
  status: 'PAID' | 'CANCELLED';
  historical?: boolean;
  createdAt: number | string;
  items: OrderItemInput[];
  [key: string]: unknown;
}

export interface SyncPushInput {
  deviceId: string;
  categories?: LwwEntityInput[];
  products?: ProductInput[];
  discountCodes?: LwwEntityInput[];
  orders?: OrderInput[];
  stockAdjustments?: StockAdjustmentInput[];
  settings?: SettingsInput | null;
}

export interface SyncPushResult {
  cursor: number;
  orderNumbers: Record<string, string>;
}

export interface SyncChangeOut {
  seq: number;
  entityType: string;
  entityId: string;
  payload: unknown;
  deleted: boolean;
}

export interface SyncPullResult {
  changes: SyncChangeOut[];
  cursor: number;
  hasMore: boolean;
}

// EntityId tetap untuk settings (satu baris per toko) di change log/pull.
export const SETTINGS_ENTITY_ID = 'settings';

// --------------------------------------------------------------- util ---

/** Salinan JSON murni (buang undefined) untuk disimpan sebagai payload. */
function cleanPayload(input: JsonObject): JsonObject {
  return JSON.parse(JSON.stringify(input)) as JsonObject;
}

/** JSON kanonis: kunci objek diurutkan rekursif, untuk hash tie-break. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as JsonObject)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function payloadHash(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

/**
 * Keputusan LWW: belum ada -> terapkan; updatedAt lebih baru -> terapkan;
 * lebih lama -> lewati; seri -> hanya bila hash payload masuk lebih besar
 * dari hash payload tersimpan (payload identik otomatis dilewati, jadi
 * push ulang tidak membuat change log baru).
 */
function shouldApplyLww(
  existing: { updatedAtMs: bigint; payload: unknown } | null,
  incomingUpdatedAtMs: number,
  incomingPayload: JsonObject,
): boolean {
  if (!existing) return true;
  const storedMs = Number(existing.updatedAtMs);
  if (incomingUpdatedAtMs !== storedMs) return incomingUpdatedAtMs > storedMs;
  return payloadHash(incomingPayload) > payloadHash(existing.payload);
}

/** Timestamp klien (ms epoch atau string ISO) menjadi ms epoch. */
function toMs(value: number | string): number {
  return typeof value === 'number' ? value : Date.parse(value);
}

/** Tanggal YYYY-MM-DD zona Asia/Jakarta dari ms epoch. */
function jakartaDate(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatOrderNumber(n: number): string {
  return `#${String(n).padStart(4, '0')}`;
}

/** Angka dari nomor klien "#0007" -> 7; tidak terbaca -> null. */
function parseOrderNumber(raw: string): number | null {
  const match = /^#?(\d+)$/.exec(raw.trim());
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(n) ? n : null;
}

async function appendChange(
  tx: Tx,
  shopId: string,
  entityType: string,
  entityId: string,
  payload: JsonObject | null,
  deleted: boolean,
): Promise<void> {
  await tx.syncChange.create({
    data: {
      shopId,
      entityType,
      entityId,
      payload: payload === null ? Prisma.DbNull : (payload as Prisma.InputJsonValue),
      deleted,
    },
  });
}

/**
 * Terapkan delta ke stok server satu produk (dijepit minimal 0) lalu catat
 * product change dengan stok absolut terkini. Produk tidak ada -> false,
 * tidak ada yang dicatat. Produk tombstone tetap disesuaikan stoknya
 * (change-nya membawa deleted=true), supaya stok tidak hilang bila produk
 * dihidupkan lagi.
 */
async function applyStockDelta(
  tx: Tx,
  shopId: string,
  productId: string,
  delta: number,
): Promise<boolean> {
  const product = await tx.syncProduct.findUnique({
    where: { shopId_id: { shopId, id: productId } },
  });
  if (!product) return false;
  const stock = Math.max(0, product.stock + delta);
  const payload: JsonObject = {
    ...(product.payload as JsonObject),
    stock,
    deleted: product.deleted,
  };
  await tx.syncProduct.update({
    where: { shopId_id: { shopId, id: productId } },
    data: { stock, payload: payload as Prisma.InputJsonValue },
  });
  await appendChange(tx, shopId, 'product', productId, payload, product.deleted);
  return true;
}

/** Jumlah qty per produk (satu produk bisa muncul di beberapa baris). */
function qtyByProduct(items: OrderItemInput[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const item of items) {
    totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.qty);
  }
  return totals;
}

// ------------------------------------------------------- entitas LWW ---

async function applyCategory(tx: Tx, shopId: string, input: LwwEntityInput): Promise<void> {
  const deleted = input.deleted ?? false;
  const payload: JsonObject = { ...cleanPayload(input), deleted };
  const existing = await tx.syncCategory.findUnique({
    where: { shopId_id: { shopId, id: input.id } },
  });
  if (!shouldApplyLww(existing, input.updatedAt, payload)) return;
  await tx.syncCategory.upsert({
    where: { shopId_id: { shopId, id: input.id } },
    create: {
      shopId,
      id: input.id,
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted,
    },
    update: {
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted,
    },
  });
  await appendChange(tx, shopId, 'category', input.id, payload, deleted);
}

async function applyProduct(tx: Tx, shopId: string, input: ProductInput): Promise<void> {
  const existing = await tx.syncProduct.findUnique({
    where: { shopId_id: { shopId, id: input.id } },
  });
  // Stok awal hanya dari klien saat pertama dibuat. Update berikutnya
  // stok klien diabaikan: payload dinormalisasi ke stok server sebelum
  // dibandingkan/dihash, supaya stok basi dari device lain tidak ikut
  // menentukan pemenang LWW.
  const stock = existing ? existing.stock : Math.max(0, Math.trunc(input.stock));
  const deleted = input.deleted ?? false;
  const payload: JsonObject = { ...cleanPayload(input), stock, deleted };
  if (!shouldApplyLww(existing, input.updatedAt, payload)) return;
  await tx.syncProduct.upsert({
    where: { shopId_id: { shopId, id: input.id } },
    create: {
      shopId,
      id: input.id,
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted,
      stock,
    },
    update: {
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted,
      stock,
    },
  });
  await appendChange(tx, shopId, 'product', input.id, payload, deleted);
}

async function applyDiscountCode(tx: Tx, shopId: string, input: LwwEntityInput): Promise<void> {
  const deleted = input.deleted ?? false;
  const payload: JsonObject = { ...cleanPayload(input), deleted };
  const existing = await tx.syncDiscountCode.findUnique({
    where: { shopId_id: { shopId, id: input.id } },
  });
  if (!shouldApplyLww(existing, input.updatedAt, payload)) return;
  await tx.syncDiscountCode.upsert({
    where: { shopId_id: { shopId, id: input.id } },
    create: {
      shopId,
      id: input.id,
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted,
    },
    update: {
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted,
    },
  });
  await appendChange(tx, shopId, 'discountCode', input.id, payload, deleted);
}

async function applySettings(tx: Tx, shopId: string, input: SettingsInput): Promise<void> {
  const payload = cleanPayload(input);
  const existing = await tx.syncSettings.findUnique({ where: { shopId } });
  if (!shouldApplyLww(existing, input.updatedAt, payload)) return;
  await tx.syncSettings.upsert({
    where: { shopId },
    create: {
      shopId,
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted: false,
    },
    update: {
      payload: payload as Prisma.InputJsonValue,
      updatedAtMs: BigInt(input.updatedAt),
      deleted: false,
    },
  });
  await appendChange(tx, shopId, 'settings', SETTINGS_ENTITY_ID, payload, false);
}

// ------------------------------------------------- stock adjustment ---

async function applyStockAdjustment(
  tx: Tx,
  shopId: string,
  input: StockAdjustmentInput,
): Promise<void> {
  const existing = await tx.syncStockAdjustment.findUnique({
    where: { shopId_id: { shopId, id: input.id } },
    select: { id: true },
  });
  // Idempotent per id: kirim ulang tidak menerapkan delta dua kali.
  if (existing) return;

  const payload = cleanPayload(input);
  await tx.syncStockAdjustment.create({
    data: {
      shopId,
      id: input.id,
      productId: input.productId,
      delta: input.delta,
      payload: payload as Prisma.InputJsonValue,
      createdAtMs: BigInt(Math.trunc(toMs(input.createdAt))),
    },
  });
  await appendChange(tx, shopId, 'stockAdjustment', input.id, payload, false);
  // Produk belum/tidak ada di server: adjustment tetap dicatat (id-nya
  // terkunci, tidak dicoba terus) tetapi delta tidak diterapkan. Bila
  // produk itu dibuat kemudian, stok awal dari klien pembuatnya yang
  // berlaku — stok awal itu pada praktiknya sudah mencerminkan
  // penyesuaian dari device yang sama.
  await applyStockDelta(tx, shopId, input.productId, input.delta);
}

// ------------------------------------------------------------- order ---

/** Naikkan counter tanggal itu minimal sampai `minimum` (order historical). */
async function raiseOrderCounter(
  tx: Tx,
  shopId: string,
  orderDate: string,
  minimum: number,
): Promise<void> {
  const counter = await tx.syncOrderCounter.findUnique({
    where: { shopId_orderDate: { shopId, orderDate } },
  });
  if (!counter) {
    await tx.syncOrderCounter.create({ data: { shopId, orderDate, lastNumber: minimum } });
  } else if (minimum > counter.lastNumber) {
    await tx.syncOrderCounter.update({
      where: { shopId_orderDate: { shopId, orderDate } },
      data: { lastNumber: minimum },
    });
  }
}

/** Nomor urut berikutnya dari counter tanggal itu (order non-historical). */
async function nextOrderNumber(tx: Tx, shopId: string, orderDate: string): Promise<string> {
  const counter = await tx.syncOrderCounter.findUnique({
    where: { shopId_orderDate: { shopId, orderDate } },
  });
  const next = (counter?.lastNumber ?? 0) + 1;
  await tx.syncOrderCounter.upsert({
    where: { shopId_orderDate: { shopId, orderDate } },
    create: { shopId, orderDate, lastNumber: next },
    update: { lastNumber: next },
  });
  return formatOrderNumber(next);
}

async function applyOrder(
  tx: Tx,
  shopId: string,
  input: OrderInput,
  orderNumbers: Record<string, string>,
): Promise<void> {
  const existing = await tx.syncOrder.findUnique({
    where: { shopId_id: { shopId, id: input.id } },
  });

  if (existing) {
    orderNumbers[input.id] = existing.displayNumber;
    // Append-only: push ulang order yang sama tidak mengubah apa pun.
    // Pengecualian satu arah: pembatalan sesudah order tersync
    // (PAID -> CANCELLED) diterima dan stok dikembalikan bila order itu
    // dulu mengurangi stok (PAID non-historical). Nomor tampil tetap.
    if (existing.status === 'PAID' && input.status === 'CANCELLED') {
      const storedPayload = existing.payload as JsonObject;
      const payload: JsonObject = {
        ...cleanPayload(input),
        number: existing.displayNumber,
        status: 'CANCELLED',
      };
      await tx.syncOrder.update({
        where: { shopId_id: { shopId, id: input.id } },
        data: { status: 'CANCELLED', payload: payload as Prisma.InputJsonValue },
      });
      await appendChange(tx, shopId, 'order', input.id, payload, false);
      if (storedPayload.historical !== true) {
        const storedItems = Array.isArray(storedPayload.items)
          ? (storedPayload.items as OrderItemInput[])
          : [];
        for (const [productId, qty] of qtyByProduct(storedItems)) {
          await applyStockDelta(tx, shopId, productId, qty);
        }
      }
    }
    return;
  }

  const orderDate = jakartaDate(toMs(input.createdAt));
  let displayNumber: string;
  if (input.historical === true) {
    // Penjualan lama: nomor klien dipertahankan, counter tanggal itu
    // dinaikkan minimal sampai angka tersebut supaya order baru sesudah
    // migrasi tidak memakai nomor yang sama.
    displayNumber = input.number;
    const parsed = parseOrderNumber(input.number);
    if (parsed !== null) await raiseOrderCounter(tx, shopId, orderDate, parsed);
  } else {
    displayNumber = await nextOrderNumber(tx, shopId, orderDate);
  }

  const payload: JsonObject = { ...cleanPayload(input), number: displayNumber };
  await tx.syncOrder.create({
    data: {
      shopId,
      id: input.id,
      payload: payload as Prisma.InputJsonValue,
      status: input.status,
      displayNumber,
      orderDate,
    },
  });
  orderNumbers[input.id] = displayNumber;
  await appendChange(tx, shopId, 'order', input.id, payload, false);

  // Hanya order PAID non-historical yang mengurangi stok, sekali saja
  // (di sini, saat pertama diterima). Historical tidak: stok awal produk
  // sudah mencerminkan penjualan lama. CANCELLED tidak mengurangi.
  // Produk yang hilang dilewati, stok dijepit minimal 0.
  if (input.status === 'PAID' && input.historical !== true) {
    for (const [productId, qty] of qtyByProduct(input.items)) {
      await applyStockDelta(tx, shopId, productId, -qty);
    }
  }
}

// ---------------------------------------------------------- push/pull ---

export async function pushSync(
  user: { shopId: string; role: Role },
  input: SyncPushInput,
): Promise<SyncPushResult> {
  const categories = input.categories ?? [];
  const products = input.products ?? [];
  const discountCodes = input.discountCodes ?? [];
  const stockAdjustments = input.stockAdjustments ?? [];
  const orders = input.orders ?? [];
  const settings = input.settings ?? null;

  // Kasir hanya boleh mengirim pesanan; katalog, stok, dan pengaturan
  // hanya pemilik. Pull boleh keduanya.
  if (
    user.role === 'CASHIER' &&
    (categories.length > 0 ||
      products.length > 0 ||
      discountCodes.length > 0 ||
      stockAdjustments.length > 0 ||
      settings !== null)
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Kasir hanya boleh mengirim data pesanan. Perubahan kategori, produk, kode diskon, stok, dan pengaturan hanya untuk pemilik.',
    );
  }

  const shopId = user.shopId;
  return prisma.$transaction(
    async (tx) => {
      // Serialkan push per toko: LWW, counter nomor order, dan stok
      // dibaca-lalu-ditulis, jadi dua device yang push bersamaan tidak
      // boleh saling menimpa di tengah jalan. Lock lepas otomatis saat
      // transaksi selesai.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${shopId})::bigint)`;

      // Urutan terapkan: katalog dulu, lalu settings, penyesuaian stok,
      // terakhir order (mengurangi stok produk yang sudah ada).
      for (const category of categories) await applyCategory(tx, shopId, category);
      for (const product of products) await applyProduct(tx, shopId, product);
      for (const code of discountCodes) await applyDiscountCode(tx, shopId, code);
      if (settings) await applySettings(tx, shopId, settings);
      for (const adjustment of stockAdjustments) {
        await applyStockAdjustment(tx, shopId, adjustment);
      }
      const orderNumbers: Record<string, string> = {};
      for (const order of orders) await applyOrder(tx, shopId, order, orderNumbers);

      const latest = await tx.syncChange.aggregate({
        where: { shopId },
        _max: { seq: true },
      });
      return { cursor: Number(latest._max.seq ?? 0n), orderNumbers };
    },
    // Push besar (ratusan entitas bergambar) butuh waktu lebih dari
    // batas transaksi bawaan Prisma.
    { maxWait: 10_000, timeout: 60_000 },
  );
}

export async function pullSync(
  shopId: string,
  since: number,
  limit: number,
): Promise<SyncPullResult> {
  const rows = await prisma.syncChange.findMany({
    where: { shopId, seq: { gt: BigInt(since) } },
    orderBy: { seq: 'asc' },
    take: limit + 1,
  });
  // Batas byte respons: Vercel Functions menolak respons > 4,5 MB,
  // dan satu halaman pull bisa berisi banyak foto produk. Halaman
  // dipotong sebelum melewati ~3,5 MB payload; sisanya diambil pull
  // berikutnya lewat kursor (hasMore). Minimal satu perubahan selalu
  // dikirim supaya kursor tetap maju.
  const MAX_PULL_BYTES = 3_500_000;
  let page = rows.slice(0, limit);
  let bytes = 0;
  let cut = page.length;
  for (let i = 0; i < page.length; i++) {
    bytes += JSON.stringify(page[i].payload ?? null).length + 128;
    if (bytes > MAX_PULL_BYTES && i > 0) {
      cut = i;
      break;
    }
  }
  page = page.slice(0, cut);
  const hasMore = rows.length > page.length;
  return {
    changes: page.map((row) => ({
      seq: Number(row.seq),
      entityType: row.entityType,
      entityId: row.entityId,
      payload: row.payload ?? null,
      deleted: row.deleted,
    })),
    // Kursor tidak pernah mundur: tanpa perubahan, kursor tetap `since`.
    cursor: page.length > 0 ? Number(page[page.length - 1].seq) : since,
    hasMore,
  };
}
