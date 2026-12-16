import assert from 'node:assert/strict';
import type { Order, Product } from '../types';
import { ApiClient, ApiError, normalizeServerUrl } from './api';
import { SyncEngine } from './engine';
import type {
  CategoryPayload,
  DiscountCodePayload,
  IdRemap,
  LocalData,
  OrderPayload,
  OutboxEntry,
  ProductPayload,
  PullChange,
  PushBody,
  SettingsPayload,
  StockAdjustmentPayload,
  SyncApi,
  SyncLocalStore,
} from './types';

/**
 * Uji mandiri engine sync dengan mock server yang mengikuti kontrak API
 * dan penyimpanan lokal in-memory (pengganti Dexie, supaya tidak perlu
 * test runner / fake-indexeddb baru). Jalankan:
 *   ./backend/node_modules/.bin/tsx src/sync/engine.test.ts
 */

class MemoryStore implements SyncLocalStore {
  data: LocalData;
  meta = new Map<string, unknown>();
  outbox: OutboxEntry[] = [];

  constructor(data: LocalData) {
    this.data = structuredClone(data);
  }
  async load(): Promise<LocalData> {
    return structuredClone(this.data);
  }
  async putCategory(category: LocalData['categories'][number]) {
    this.data.categories = [
      ...this.data.categories.filter((c) => c.id !== category.id),
      structuredClone(category),
    ];
  }
  async deleteCategory(id: string) {
    this.data.categories = this.data.categories.filter((c) => c.id !== id);
  }
  async putProduct(product: Product) {
    this.data.products = [
      ...this.data.products.filter((p) => p.id !== product.id),
      structuredClone(product),
    ];
  }
  async deleteProduct(id: string) {
    this.data.products = this.data.products.filter((p) => p.id !== id);
  }
  async putDiscountCode(code: LocalData['discountCodes'][number]) {
    this.data.discountCodes = [
      ...this.data.discountCodes.filter((c) => c.id !== code.id),
      structuredClone(code),
    ];
  }
  async deleteDiscountCode(id: string) {
    this.data.discountCodes = this.data.discountCodes.filter((c) => c.id !== id);
  }
  async putOrder(order: Order) {
    this.data.orders = [
      ...this.data.orders.filter((o) => o.id !== order.id),
      structuredClone(order),
    ];
  }
  async putStockLog(log: LocalData['stockLogs'][number]) {
    this.data.stockLogs = [
      ...this.data.stockLogs.filter((l) => l.id !== log.id),
      structuredClone(log),
    ];
  }
  async putSettings(settings: NonNullable<LocalData['settings']>) {
    this.data.settings = structuredClone(settings);
  }
  async remapIds(remap: IdRemap) {
    for (const [oldId, newId] of remap.categories) {
      this.data.categories = this.data.categories.map((c) =>
        c.id === oldId ? { ...c, id: newId } : c,
      );
      this.data.products = this.data.products.map((p) =>
        p.categoryId === oldId ? { ...p, categoryId: newId } : p,
      );
    }
    for (const [oldId, newId] of remap.products) {
      this.data.products = this.data.products.map((p) =>
        p.id === oldId ? { ...p, id: newId } : p,
      );
      this.data.stockLogs = this.data.stockLogs.map((l) =>
        l.productId === oldId ? { ...l, productId: newId } : l,
      );
      this.data.orders = this.data.orders.map((o) => ({
        ...o,
        items: o.items.map((i) =>
          i.productId === oldId ? { ...i, productId: newId } : i,
        ),
      }));
    }
    for (const [oldId, newId] of remap.discountCodes) {
      this.data.discountCodes = this.data.discountCodes.map((c) =>
        c.id === oldId ? { ...c, id: newId } : c,
      );
    }
  }
  async getMeta(key: string) {
    const value = this.meta.get(key);
    return value === undefined ? undefined : structuredClone(value);
  }
  async setMeta(key: string, value: unknown) {
    this.meta.set(key, structuredClone(value));
  }
  async deleteMeta(key: string) {
    this.meta.delete(key);
  }
  async outboxAdd(entry: OutboxEntry) {
    this.outbox.push(structuredClone(entry));
  }
  async outboxList(shopKey: string) {
    return structuredClone(this.outbox.filter((e) => e.shopKey === shopKey));
  }
  async outboxRemove(id: string) {
    this.outbox = this.outbox.filter((e) => e.id !== id);
  }
  async outboxClear(shopKey: string) {
    this.outbox = this.outbox.filter((e) => e.shopKey !== shopKey);
  }
}

/** Mock server mengikuti semantik kontrak: LWW, stok via order/adjustment. */
class MockServer implements SyncApi {
  categories = new Map<string, CategoryPayload>();
  products = new Map<string, ProductPayload>();
  discountCodes = new Map<string, DiscountCodePayload>();
  orders = new Map<string, OrderPayload>();
  adjustments = new Map<string, StockAdjustmentPayload>();
  settings: SettingsPayload | null = null;
  changes: PullChange[] = [];
  seq = 0;
  pushBodies: PushBody[] = [];
  online = true;
  private orderSeqByDay = new Map<string, number>();

  private emit(
    entityType: PullChange['entityType'],
    entityId: string,
    payload: unknown,
    deleted = false,
  ) {
    this.seq += 1;
    this.changes.push({
      seq: this.seq,
      entityType,
      entityId,
      payload: structuredClone(payload),
      deleted,
    });
  }

  private emitProduct(product: ProductPayload) {
    this.emit('product', product.id, product);
  }

  async push(body: PushBody) {
    if (!this.online) throw new ApiError('offline', { network: true });
    this.pushBodies.push(structuredClone(body));
    const orderNumbers: Record<string, string> = {};

    for (const category of body.categories) {
      const existing = this.categories.get(category.id);
      if (existing && category.updatedAt < existing.updatedAt) continue;
      if (category.deleted) {
        this.categories.delete(category.id);
        this.emit('category', category.id, category, true);
      } else {
        this.categories.set(category.id, structuredClone(category));
        this.emit('category', category.id, category);
      }
    }
    for (const product of body.products) {
      const existing = this.products.get(product.id);
      if (product.deleted) {
        this.products.delete(product.id);
        this.emit('product', product.id, product, true);
      } else if (!existing) {
        this.products.set(product.id, structuredClone(product));
        this.emitProduct(product);
      } else if (product.updatedAt >= existing.updatedAt) {
        // Update produk tidak menimpa stok server.
        const merged = { ...structuredClone(product), stock: existing.stock };
        this.products.set(product.id, merged);
        this.emitProduct(merged);
      }
    }
    for (const code of body.discountCodes) {
      const existing = this.discountCodes.get(code.id);
      if (existing && code.updatedAt < existing.updatedAt) continue;
      if (code.deleted) {
        this.discountCodes.delete(code.id);
        this.emit('discountCode', code.id, code, true);
      } else {
        this.discountCodes.set(code.id, structuredClone(code));
        this.emit('discountCode', code.id, code);
      }
    }
    if (body.settings) {
      if (!this.settings || body.settings.updatedAt >= this.settings.updatedAt) {
        this.settings = {
          ...body.settings,
          danaQrImage: body.settings.danaQrImage ?? this.settings?.danaQrImage ?? '',
        };
        this.emit('settings', 'settings', this.settings);
      }
    }
    for (const adjustment of body.stockAdjustments) {
      if (this.adjustments.has(adjustment.id)) continue;
      this.adjustments.set(adjustment.id, structuredClone(adjustment));
      this.emit('stockAdjustment', adjustment.id, adjustment);
      const product = this.products.get(adjustment.productId);
      if (product) {
        product.stock += adjustment.delta;
        this.emitProduct(product);
      }
    }
    for (const order of body.orders) {
      const existing = this.orders.get(order.id);
      if (existing) {
        orderNumbers[order.id] = existing.number;
        continue;
      }
      let number = order.number;
      if (!order.historical) {
        const day = new Date(order.createdAt).toISOString().slice(0, 10);
        const next = (this.orderSeqByDay.get(day) ?? 0) + 1;
        this.orderSeqByDay.set(day, next);
        number = `#${String(next).padStart(4, '0')}`;
      }
      const stored = { ...structuredClone(order), number };
      delete stored.historical;
      this.orders.set(order.id, stored);
      orderNumbers[order.id] = number;
      this.emit('order', order.id, stored);
      if (order.status === 'PAID' && !order.historical) {
        const qtyByProduct = new Map<string, number>();
        for (const item of order.items) {
          qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.qty);
        }
        for (const [productId, qty] of qtyByProduct) {
          const product = this.products.get(productId);
          if (product) {
            product.stock -= qty;
            this.emitProduct(product);
          }
        }
      }
    }
    return { cursor: this.seq, orderNumbers };
  }

  async pull(since: number, limit: number) {
    if (!this.online) throw new ApiError('offline', { network: true });
    const rest = this.changes.filter((c) => c.seq > since);
    const page = rest.slice(0, limit);
    return {
      changes: structuredClone(page),
      cursor: page.length ? page[page.length - 1].seq : since,
      hasMore: rest.length > page.length,
    };
  }
}

const NOW = 1_700_000_000_000;

function seedData(prefix: string): LocalData {
  return {
    categories: [{ id: `${prefix}-cat`, name: 'Es teh' }],
    products: [
      {
        id: `${prefix}-manis`,
        name: 'Es Teh Manis',
        price: 5000,
        stock: 50,
        categoryId: `${prefix}-cat`,
        color: '#7A3E1D',
        variant: 'gula',
        unit: 'gelas',
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: `${prefix}-leci`,
        name: 'Es Teh Leci',
        price: 10000,
        stock: 4,
        categoryId: `${prefix}-cat`,
        color: '#D77A7A',
        variant: 'gula',
        unit: 'gelas',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    discountCodes: [],
    orders: [],
    stockLogs: [],
    settings: {
      id: 'settings',
      danaQrImage: '',
      shopName: 'Es Teh',
      lowStockThreshold: 5,
    },
  };
}

function addPaidOrder(
  store: MemoryStore,
  id: string,
  productId: string,
  qty: number,
  number: string,
) {
  const product = store.data.products.find((p) => p.id === productId);
  assert.ok(product, `produk ${productId} ada`);
  product.stock -= qty;
  product.updatedAt += 1;
  store.data.orders.push({
    id,
    number,
    type: 'DINE_IN',
    items: [{ productId, name: product.name, price: product.price, qty, variant: 'gula', variantLevel: 'normal' }],
    subtotal: product.price * qty,
    discount: 0,
    total: product.price * qty,
    paymentMethod: 'TUNAI',
    cashReceived: product.price * qty,
    change: 0,
    status: 'PAID',
    createdAt: NOW + 1000,
    paidAt: NOW + 1000,
  });
}

async function main() {
  // --- Normalisasi alamat server + login web memakai cookie ---
  assert.equal(normalizeServerUrl('kasir.tokoku.id/'), 'https://kasir.tokoku.id');
  assert.equal(normalizeServerUrl(' https://kasir.tokoku.id/// '), 'https://kasir.tokoku.id');
  assert.equal(normalizeServerUrl('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(normalizeServerUrl(''), '');
  const fetchCalls: { url: string; init?: RequestInit }[] = [];
  const api = new ApiClient({
    getServer: () => 'https://kasir.tokoku.id',
    fetchFn: async (url, init) => {
      fetchCalls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          accessToken: 'token-akses',
          user: { id: 'u1', fullName: 'Pemilik', email: 'a@b.id', role: 'OWNER' },
          shop: { id: 's1', name: 'Es Teh' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  assert.equal(api.isApk(), false, 'tanpa jembatan native dianggap web');
  await api.login('a@b.id', 'rahasia');
  assert.equal(fetchCalls[0].init?.credentials, 'include', 'login web memakai cookie');
  console.log('PASS normalisasi server + login web cookie');

  const server = new MockServer();
  const shopKey = 'https://kasir.tokoku.id|s1';

  // --- Baseline device pertama mengunggah sekali, login ulang tidak ulang ---
  const storeA = new MemoryStore(seedData('a'));
  const engineA = new SyncEngine({ store: storeA, api: server, deviceId: 'device-a' });
  const first = await engineA.sync(shopKey, 'OWNER');
  assert.ok(first.pushedEntities > 0, 'baseline mengunggah data awal');
  assert.equal(server.products.size, 2);
  assert.equal(server.categories.size, 1);
  const second = await engineA.sync(shopKey, 'OWNER');
  assert.equal(second.pushedEntities, 0, 'sync kedua tidak mengunggah ulang');
  const engineARelogin = new SyncEngine({ store: storeA, api: server, deviceId: 'device-a' });
  const relogin = await engineARelogin.sync(shopKey, 'OWNER');
  assert.equal(relogin.pushedEntities, 0, 'login ulang tidak mengunggah ulang');
  console.log('PASS baseline sekali + login ulang tanpa unggah ulang');

  // --- Order offline masuk antrean, terkirim saat online ---
  addPaidOrder(storeA, 'order-a1', 'a-manis', 2, '#0099');
  server.online = false;
  await assert.rejects(engineA.sync(shopKey, 'OWNER'), /offline/);
  const pending = await engineA.pendingCount(shopKey);
  assert.ok(pending > 0, `outbox persisten berisi antrean (${pending})`);
  assert.equal(server.orders.has('order-a1'), false, 'order belum sampai server saat offline');
  server.online = true;
  await engineA.sync(shopKey, 'OWNER');
  assert.equal(server.orders.get('order-a1')?.number, '#0001', 'nomor final dari server');
  assert.equal(
    storeA.data.orders.find((o) => o.id === 'order-a1')?.number,
    '#0001',
    'nomor lokal diganti nomor final server',
  );
  assert.equal(server.products.get('a-manis')?.stock, 48, 'stok server berkurang sekali');
  assert.equal(await engineA.pendingCount(shopKey), 0, 'outbox kosong setelah terkirim');
  const again = await engineA.sync(shopKey, 'OWNER');
  assert.equal(again.pushedEntities, 0);
  assert.equal(server.products.get('a-manis')?.stock, 48, 'tidak dobel kurang');
  console.log('PASS order offline antre di outbox lalu terkirim');

  // --- Device kedua: remap nama sama, order lama historical ---
  const storeB = new MemoryStore(seedData('b'));
  addPaidOrder(storeB, 'order-b-lama', 'b-leci', 1, '#0007');
  const engineB = new SyncEngine({ store: storeB, api: server, deviceId: 'device-b' });
  await engineB.sync(shopKey, 'OWNER');
  assert.equal(storeB.data.products.length, 2, 'menu tidak mengganda');
  assert.deepEqual(
    storeB.data.products.map((p) => p.id).sort(),
    ['a-leci', 'a-manis'],
    'id produk diremap ke id server',
  );
  assert.equal(storeB.data.categories[0].id, 'a-cat', 'id kategori diremap');
  assert.equal(
    storeB.data.orders.find((o) => o.id === 'order-b-lama')?.items[0].productId,
    'a-leci',
    'productId item order diremap',
  );
  assert.equal(
    storeB.data.products.find((p) => p.id === 'a-manis')?.stock,
    48,
    'stok produk cocok mengikuti server',
  );
  assert.equal(server.products.get('a-leci')?.stock, 4, 'order historical tidak mengurangi stok server');
  assert.equal(server.orders.get('order-b-lama')?.number, '#0007', 'nomor historical dipertahankan');
  assert.equal(server.products.size, 2, 'server tidak punya menu ganda');
  console.log('PASS remap device kedua + order historical');

  // --- Pull menerapkan order device lain ---
  addPaidOrder(storeB, 'order-b1', 'a-manis', 3, '#0002');
  await engineB.sync(shopKey, 'OWNER');
  assert.equal(server.products.get('a-manis')?.stock, 45);
  await engineA.sync(shopKey, 'OWNER');
  assert.ok(
    storeA.data.orders.some((o) => o.id === 'order-b1'),
    'order device lain masuk tabel orders lokal',
  );
  assert.equal(
    storeA.data.products.find((p) => p.id === 'a-manis')?.stock,
    45,
    'stok server diterapkan dari pull',
  );
  console.log('PASS pull order device lain');

  // --- Adjustment Adj stock + edit stok langsung (sintetis) ---
  const manisA = storeA.data.products.find((p) => p.id === 'a-manis');
  assert.ok(manisA);
  manisA.stock += 10;
  manisA.updatedAt += 10;
  storeA.data.stockLogs.push({
    id: 'adj-log-1',
    productId: 'a-manis',
    change: 10,
    reason: 'ADJUSTMENT_ADD',
    createdAt: NOW + 2000,
  });
  const leciA = storeA.data.products.find((p) => p.id === 'a-leci');
  assert.ok(leciA);
  leciA.stock += 6; // edit langsung di form produk, tanpa stockLog
  leciA.updatedAt += 10;
  await engineA.sync(shopKey, 'OWNER');
  assert.equal(server.products.get('a-manis')?.stock, 55, 'adjustment terkirim');
  assert.equal(server.products.get('a-leci')?.stock, 10, 'selisih stok sintetis terkirim');
  const afterAdj = await engineA.sync(shopKey, 'OWNER');
  assert.equal(afterAdj.pushedEntities, 0, 'adjustment tidak terkirim dua kali');
  assert.equal(server.products.get('a-manis')?.stock, 55);
  console.log('PASS adjustment + selisih stok sintetis');

  // --- Foto + QR terlalu besar dilewati dengan peringatan ---
  const leciPhoto = storeA.data.products.find((p) => p.id === 'a-leci');
  assert.ok(leciPhoto);
  leciPhoto.imageData = `data:image/png;base64,${'x'.repeat(700_000)}`;
  leciPhoto.updatedAt += 10;
  assert.ok(storeA.data.settings);
  storeA.data.settings.danaQrImage = `data:image/png;base64,${'y'.repeat(700_000)}`;
  storeA.data.settings.qrisPayload = 'PAYLOAD-QRIS-VALID';
  storeA.data.settings.updatedAt = NOW + 5000;
  const photoSync = await engineA.sync(shopKey, 'OWNER');
  assert.equal(server.products.get('a-leci')?.imageData, undefined, 'foto besar tidak dikirim');
  assert.ok(
    photoSync.warnings.some((w) => w.includes('Foto Es Teh Leci terlalu besar')),
    `peringatan foto tampil: ${photoSync.warnings.join(' | ')}`,
  );
  assert.ok(
    photoSync.warnings.some((w) => w.includes('Gambar QRIS terlalu besar')),
    'peringatan QR tampil',
  );
  assert.equal(server.settings?.qrisPayload, 'PAYLOAD-QRIS-VALID', 'payload QRIS tetap terkirim');
  assert.ok(
    (storeA.data.products.find((p) => p.id === 'a-leci')?.imageData?.length ?? 0) > 700_000,
    'foto lokal tidak terhapus oleh echo pull',
  );
  const photoAgain = await engineA.sync(shopKey, 'OWNER');
  assert.equal(photoAgain.pushedEntities, 0, 'foto besar tidak di-push berulang');
  console.log('PASS foto + QR terlalu besar dilewati');

  // --- Kasir hanya push order ---
  const storeC = new MemoryStore(seedData('c'));
  const engineC = new SyncEngine({ store: storeC, api: server, deviceId: 'device-c' });
  const bodiesBefore = server.pushBodies.length;
  await engineC.sync(shopKey, 'CASHIER');
  const cashierBodies = server.pushBodies.slice(bodiesBefore);
  for (const body of cashierBodies) {
    assert.equal(body.categories.length, 0);
    assert.equal(body.products.length, 0);
    assert.equal(body.discountCodes.length, 0);
    assert.equal(body.stockAdjustments.length, 0);
    assert.equal(body.settings, null);
  }
  assert.equal(server.products.size, 2, 'kasir tidak menggandakan katalog');
  addPaidOrder(storeC, 'order-c1', 'a-manis', 5, '#0003');
  await engineC.sync(shopKey, 'CASHIER');
  assert.equal(server.products.get('a-manis')?.stock, 50, 'order kasir mengurangi stok server');
  console.log('PASS kasir hanya push order');

  console.log('SEMUA UJI ENGINE LULUS');
}

main().catch((err) => {
  console.error('UJI GAGAL:', err);
  process.exit(1);
});
