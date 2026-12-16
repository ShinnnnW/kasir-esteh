import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';

/**
 * Integration test sync antar-device melawan PostgreSQL asli
 * (embedded-postgres, khusus test) + migrasi Prisma yang sama dengan
 * produksi, pola yang sama seperti integration.test.ts.
 * Catatan: PostgreSQL menolak jalan sebagai root, jadi di VM ini test
 * dijalankan sebagai user non-root (nobody) dari salinan folder backend.
 */

const OWNER = {
  shopName: 'Es Teh Kita',
  fullName: 'Rina Pemilik',
  email: 'pemilik@toko.com',
  password: 'teh-melati-ungu-42',
};
const CASHIER = {
  fullName: 'Dodi Kasir',
  email: 'dodi@toko.com',
  password: 'sementara-dodi-99',
};

// APP_ORIGIN dua origin dipisah koma, untuk menguji CORS multi-origin.
// Diisi sebelum modul aplikasi diimpor (env dibaca saat import).
const WEB_ORIGIN = 'http://localhost:5173';
const SECOND_ORIGIN = 'https://kasir.example.com';

let pg: EmbeddedPostgres;
let app: Express;
let prisma: PrismaClient;

let ownerAccess = '';
let cashierAccess = '';

// Waktu dasar untuk updatedAt LWW dan tanggal order tetap
// (2026-12-17 09:00 Asia/Jakarta) supaya counter nomor deterministik.
const T0 = Date.UTC(2026, 11, 17, 2, 0, 0);

const CATEGORY = { id: 'cat-teh', name: 'Teh', updatedAt: T0 };
const PRODUCT = {
  id: 'prod-es-teh',
  name: 'Es Teh Manis',
  price: 5000,
  stock: 10,
  categoryId: 'cat-teh',
  variant: 'gula',
  color: '#0ea5e9',
  unit: 'cup',
  createdAt: T0,
  updatedAt: T0,
};

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    number: '#0001',
    type: 'TAKEAWAY',
    items: [
      {
        productId: 'prod-es-teh',
        name: 'Es Teh Manis',
        price: 5000,
        qty: 2,
        variant: 'gula',
        variantLevel: 'Sedang',
      },
    ],
    subtotal: 10000,
    discount: 0,
    total: 10000,
    paymentMethod: 'TUNAI',
    cashReceived: 10000,
    change: 0,
    status: 'PAID',
    createdAt: T0 + 60_000,
    paidAt: T0 + 60_000,
    ...overrides,
  };
}

type Change = {
  seq: number;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown> | null;
  deleted: boolean;
};

async function push(access: string, body: Record<string, unknown>) {
  return request(app)
    .post('/sync/push')
    .set('Authorization', `Bearer ${access}`)
    .send({ deviceId: 'device-owner-web', ...body });
}

async function pull(access: string, since = 0, limit?: number) {
  const query = limit === undefined ? `since=${since}` : `since=${since}&limit=${limit}`;
  const res = await request(app)
    .get(`/sync/pull?${query}`)
    .set('Authorization', `Bearer ${access}`);
  expect(res.status).toBe(200);
  return res.body as { changes: Change[]; cursor: number; hasMore: boolean };
}

/** Stok produk dari product change terakhir di pull sejak awal. */
async function latestStock(access: string): Promise<number> {
  const { changes } = await pull(access, 0, 500);
  const productChanges = changes.filter(
    (c) => c.entityType === 'product' && c.entityId === PRODUCT.id,
  );
  const last = productChanges[productChanges.length - 1];
  return last.payload!.stock as number;
}

beforeAll(async () => {
  process.env.APP_ORIGIN = `${WEB_ORIGIN},${SECOND_ORIGIN}`;

  const { existsSync } = await import('node:fs');
  const nativeLib = path.join(
    __dirname,
    '../node_modules/@embedded-postgres/linux-x64/native/lib',
  );
  if (existsSync(nativeLib)) {
    process.env.LD_LIBRARY_PATH = [nativeLib, process.env.LD_LIBRARY_PATH]
      .filter(Boolean)
      .join(':');
  }

  const port = 20000 + Math.floor(Math.random() * 20000);
  const makePg = (initdbFlags?: string[]) =>
    new EmbeddedPostgres({
      databaseDir: mkdtempSync(path.join(tmpdir(), 'kasir-sync-pg-')),
      user: 'kasir',
      password: 'kasir-test',
      port,
      persistent: false,
      initdbFlags,
      onLog: (message: string) => console.log('[embedded-postgres]', message.trim()),
      onError: (message: unknown) => console.error('[embedded-postgres]', message),
    });
  pg = makePg();
  try {
    await pg.initialise();
  } catch {
    pg = makePg(['--lc-messages=C.utf8', '--encoding=UTF8', '--locale=C.utf8']);
    await pg.initialise();
  }
  await pg.start();
  await pg.createDatabase('kasir_sync_test');

  process.env.DATABASE_URL = `postgresql://kasir:kasir-test@localhost:${port}/kasir_sync_test`;
  process.env.DIRECT_URL = process.env.DATABASE_URL;

  const backendRoot = path.join(__dirname, '..');
  const schemaEngine = path.join(
    backendRoot,
    'node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x',
  );
  const queryEngine = path.join(
    backendRoot,
    'node_modules/@prisma/engines/libquery_engine-debian-openssl-3.0.x.so.node',
  );
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: backendRoot,
    env: {
      ...process.env,
      ...(existsSync(schemaEngine) ? { PRISMA_SCHEMA_ENGINE_BINARY: schemaEngine } : {}),
      ...(existsSync(queryEngine) ? { PRISMA_QUERY_ENGINE_LIBRARY: queryEngine } : {}),
    },
    stdio: 'pipe',
  });

  const appModule = await import('../src/app');
  const prismaModule = await import('../src/lib/prisma');
  app = appModule.createApp();
  prisma = prismaModule.prisma;
});

afterAll(async () => {
  await prisma?.$disconnect().catch(() => undefined);
  await pg?.stop().catch(() => undefined);
});

describe('sync dasar: push katalog + order, pull melihat semuanya', () => {
  it('setup owner (web) tidak memberi refreshToken di body', async () => {
    const res = await request(app).post('/auth/setup-owner').send(OWNER);
    expect(res.status).toBe(201);
    expect(res.body.refreshToken).toBeUndefined();
    ownerAccess = res.body.accessToken;
  });

  it('push tanpa token ditolak 401', async () => {
    const res = await request(app).post('/sync/push').send({ deviceId: 'x' });
    expect(res.status).toBe(401);
  });

  it('push kategori+produk(stok 10)+order PAID qty 2 -> stok 8, nomor final', async () => {
    const res = await push(ownerAccess, {
      categories: [CATEGORY],
      products: [PRODUCT],
      discountCodes: [
        {
          id: 'disc-hemat',
          code: 'HEMAT10',
          mode: 'persen',
          value: 10,
          active: true,
          createdAt: T0,
          updatedAt: T0,
        },
      ],
      settings: {
        shopName: 'Es Teh Kita',
        lowStockThreshold: 5,
        danaQrImage: null,
        updatedAt: T0,
      },
      orders: [makeOrder()],
    });
    expect(res.status).toBe(200);
    expect(res.body.orderNumbers).toEqual({ 'order-1': '#0001' });
    expect(res.body.cursor).toBeGreaterThan(0);

    const { changes, cursor, hasMore } = await pull(ownerAccess, 0);
    expect(hasMore).toBe(false);
    expect(cursor).toBe(res.body.cursor);
    const types = changes.map((c) => `${c.entityType}:${c.entityId}`);
    expect(types).toContain('category:cat-teh');
    expect(types).toContain('discountCode:disc-hemat');
    expect(types).toContain('settings:settings');
    expect(types).toContain('order:order-1');
    const order = changes.find((c) => c.entityType === 'order');
    expect(order!.payload!.number).toBe('#0001');
    // Product change terakhir membawa stok server terkini: 10 - 2 = 8.
    expect(await latestStock(ownerAccess)).toBe(8);
  });

  it('push order yang sama lagi idempotent: satu order, stok tetap 8, nomor sama', async () => {
    const before = await pull(ownerAccess, 0);
    const res = await push(ownerAccess, { orders: [makeOrder()] });
    expect(res.status).toBe(200);
    expect(res.body.orderNumbers).toEqual({ 'order-1': '#0001' });
    const after = await pull(ownerAccess, before.cursor);
    expect(after.changes).toEqual([]);
    expect(await latestStock(ownerAccess)).toBe(8);
    expect(await prisma.syncOrder.count()).toBe(1);
  });

  it('sesi kedua (login lagi) pull melihat order yang sama', async () => {
    const login = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(login.status).toBe(200);
    expect(login.body.refreshToken).toBeUndefined();
    const { changes } = await pull(login.body.accessToken, 0);
    const order = changes.find((c) => c.entityType === 'order' && c.entityId === 'order-1');
    expect(order).toBeTruthy();
    expect(order!.payload!.number).toBe('#0001');
  });

  it('pull dengan limit kecil hasMore dan kursor maju', async () => {
    const first = await pull(ownerAccess, 0, 2);
    expect(first.changes).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    const second = await pull(ownerAccess, first.cursor, 2);
    expect(second.changes[0].seq).toBeGreaterThan(first.cursor);
  });
});

describe('stock adjustment dua device', () => {
  it('+5 dan -3 dari device berbeda -> stok 10; kirim ulang tidak berubah', async () => {
    const adjA = { id: 'adj-a', productId: PRODUCT.id, delta: 5, createdAt: T0 + 120_000 };
    const adjB = { id: 'adj-b', productId: PRODUCT.id, delta: -3, createdAt: T0 + 180_000 };

    const resA = await request(app)
      .post('/sync/push')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ deviceId: 'device-a', stockAdjustments: [adjA] });
    expect(resA.status).toBe(200);
    expect(await latestStock(ownerAccess)).toBe(13);

    const resB = await request(app)
      .post('/sync/push')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ deviceId: 'device-b', stockAdjustments: [adjB] });
    expect(resB.status).toBe(200);
    expect(await latestStock(ownerAccess)).toBe(10);

    const before = await pull(ownerAccess, 0);
    const again = await push(ownerAccess, { stockAdjustments: [adjA] });
    expect(again.status).toBe(200);
    const after = await pull(ownerAccess, before.cursor);
    expect(after.changes).toEqual([]);
    expect(await latestStock(ownerAccess)).toBe(10);
  });
});

describe('nomor order: historical dan tabrakan nomor klien', () => {
  it('order historical mempertahankan nomor klien dan tidak mengurangi stok', async () => {
    const res = await push(ownerAccess, {
      orders: [
        makeOrder({
          id: 'order-historical',
          number: '#0007',
          historical: true,
          items: [
            { productId: PRODUCT.id, name: 'Es Teh Manis', price: 5000, qty: 3 },
          ],
          subtotal: 15000,
          total: 15000,
          cashReceived: 15000,
          createdAt: T0 + 240_000,
          paidAt: T0 + 240_000,
        }),
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.orderNumbers).toEqual({ 'order-historical': '#0007' });
    expect(await latestStock(ownerAccess)).toBe(10);
  });

  it('dua order non-historical nomor klien sama-sama #0001 -> nomor final beda', async () => {
    // Counter tanggal itu sudah naik ke 7 oleh order historical, jadi
    // order baru berikutnya #0008 dan #0009 walau klien bilang #0001.
    const mk = (id: string, offset: number) =>
      makeOrder({
        id,
        number: '#0001',
        items: [{ productId: PRODUCT.id, name: 'Es Teh Manis', price: 5000, qty: 1 }],
        subtotal: 5000,
        total: 5000,
        cashReceived: 5000,
        createdAt: T0 + offset,
        paidAt: T0 + offset,
      });
    const res = await push(ownerAccess, {
      orders: [mk('order-2', 300_000), mk('order-3', 360_000)],
    });
    expect(res.status).toBe(200);
    expect(res.body.orderNumbers).toEqual({ 'order-2': '#0008', 'order-3': '#0009' });
    expect(await latestStock(ownerAccess)).toBe(8);
  });
});

describe('LWW produk', () => {
  it('update produk lama ditolak; update baru diterapkan tanpa menimpa stok', async () => {
    const stale = await push(ownerAccess, {
      products: [{ ...PRODUCT, name: 'Nama Basi', stock: 999, updatedAt: T0 - 1000 }],
    });
    expect(stale.status).toBe(200);
    let { changes } = await pull(ownerAccess, 0, 500);
    let productChanges = changes.filter((c) => c.entityType === 'product');
    expect(productChanges[productChanges.length - 1].payload!.name).toBe('Es Teh Manis');

    const fresh = await push(ownerAccess, {
      products: [{ ...PRODUCT, name: 'Es Teh Manis Jumbo', stock: 999, updatedAt: T0 + 1000 }],
    });
    expect(fresh.status).toBe(200);
    ({ changes } = await pull(ownerAccess, 0, 500));
    productChanges = changes.filter((c) => c.entityType === 'product');
    const last = productChanges[productChanges.length - 1];
    expect(last.payload!.name).toBe('Es Teh Manis Jumbo');
    // Stok klien 999 diabaikan; stok server tetap 8.
    expect(last.payload!.stock).toBe(8);
  });

  it('tombstone kategori masuk change log sebagai deleted', async () => {
    const res = await push(ownerAccess, {
      categories: [{ id: 'cat-sementara', name: 'Sementara', updatedAt: T0 + 2000 }],
    });
    expect(res.status).toBe(200);
    const del = await push(ownerAccess, {
      categories: [
        { id: 'cat-sementara', name: 'Sementara', updatedAt: T0 + 3000, deleted: true },
      ],
    });
    expect(del.status).toBe(200);
    const { changes } = await pull(ownerAccess, res.body.cursor);
    const tombstone = changes.find(
      (c) => c.entityType === 'category' && c.entityId === 'cat-sementara',
    );
    expect(tombstone!.deleted).toBe(true);
  });

  it('validasi: array di atas 500 dan gambar terlalu besar ditolak 400', async () => {
    const tooMany = await push(ownerAccess, {
      categories: Array.from({ length: 501 }, (_, i) => ({
        id: `cat-${i}`,
        name: 'X',
        updatedAt: T0,
      })),
    });
    expect(tooMany.status).toBe(400);
    const bigImage = await push(ownerAccess, {
      products: [{ ...PRODUCT, imageData: 'a'.repeat(800_001), updatedAt: T0 + 4000 }],
    });
    expect(bigImage.status).toBe(400);
  });
});

describe('peran kasir', () => {
  it('kasir boleh push order dan pull, push produk/settings ditolak 403', async () => {
    const created = await request(app)
      .post('/cashiers')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send(CASHIER);
    expect(created.status).toBe(201);

    const login = await request(app)
      .post('/auth/login')
      .send({ email: CASHIER.email, password: CASHIER.password });
    expect(login.status).toBe(200);
    cashierAccess = login.body.accessToken;

    const orderRes = await request(app)
      .post('/sync/push')
      .set('Authorization', `Bearer ${cashierAccess}`)
      .send({
        deviceId: 'device-kasir',
        orders: [
          makeOrder({
            id: 'order-kasir',
            items: [{ productId: PRODUCT.id, name: 'Es Teh Manis', price: 5000, qty: 1 }],
            subtotal: 5000,
            total: 5000,
            cashReceived: 5000,
            createdAt: T0 + 420_000,
            paidAt: T0 + 420_000,
          }),
        ],
      });
    expect(orderRes.status).toBe(200);
    expect(orderRes.body.orderNumbers).toEqual({ 'order-kasir': '#0010' });
    expect(await latestStock(ownerAccess)).toBe(7);

    const productRes = await request(app)
      .post('/sync/push')
      .set('Authorization', `Bearer ${cashierAccess}`)
      .send({ deviceId: 'device-kasir', products: [{ ...PRODUCT, updatedAt: T0 + 5000 }] });
    expect(productRes.status).toBe(403);
    expect(productRes.body.error.message).toContain('Kasir hanya boleh');

    const settingsRes = await request(app)
      .post('/sync/push')
      .set('Authorization', `Bearer ${cashierAccess}`)
      .send({
        deviceId: 'device-kasir',
        settings: { shopName: 'Diganti Kasir', lowStockThreshold: 1, updatedAt: T0 + 5000 },
      });
    expect(settingsRes.status).toBe(403);

    const pulled = await pull(cashierAccess, 0, 5);
    expect(pulled.changes.length).toBeGreaterThan(0);
  });
});

describe('jalur token APK', () => {
  it('login APK memberi refreshToken di body; refresh via header bekerja', async () => {
    const login = await request(app)
      .post('/auth/login')
      .set('x-kasir-client', 'apk')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(login.status).toBe(200);
    expect(typeof login.body.refreshToken).toBe('string');
    expect(login.body.refreshToken.length).toBeGreaterThan(10);
    // Cookie tetap diset juga.
    const setCookie = (login.headers['set-cookie'] as unknown as string[]).join(' | ');
    expect(setCookie).toContain('refresh_token=');

    const refreshed = await request(app)
      .post('/auth/refresh')
      .set('x-kasir-client', 'apk')
      .set('x-refresh-token', login.body.refreshToken);
    expect(refreshed.status).toBe(200);
    expect(typeof refreshed.body.refreshToken).toBe('string');
    expect(refreshed.body.refreshToken).not.toBe(login.body.refreshToken);

    // Logout via header mencabut keluarga token itu.
    const logout = await request(app)
      .post('/auth/logout')
      .set('x-refresh-token', refreshed.body.refreshToken);
    expect(logout.status).toBe(204);
    const afterLogout = await request(app)
      .post('/auth/refresh')
      .set('x-kasir-client', 'apk')
      .set('x-refresh-token', refreshed.body.refreshToken);
    expect(afterLogout.status).toBe(401);
  });

  it('login web biasa tidak memberi refreshToken di body', async () => {
    const login = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(login.status).toBe(200);
    expect(login.body.refreshToken).toBeUndefined();
    ownerAccess = login.body.accessToken;
  });

  it('ganti password APK memberi refreshToken baru di body', async () => {
    const login = await request(app)
      .post('/auth/login')
      .set('x-kasir-client', 'apk')
      .send({ email: CASHIER.email, password: CASHIER.password });
    expect(login.status).toBe(200);

    const changed = await request(app)
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .set('x-kasir-client', 'apk')
      .set('x-refresh-token', login.body.refreshToken)
      .send({ currentPassword: CASHIER.password, newPassword: 'dodi-baru-ungu-7' });
    expect(changed.status).toBe(200);
    expect(typeof changed.body.refreshToken).toBe('string');
    expect(changed.body.refreshToken).not.toBe(login.body.refreshToken);

    const refreshed = await request(app)
      .post('/auth/refresh')
      .set('x-kasir-client', 'apk')
      .set('x-refresh-token', changed.body.refreshToken);
    expect(refreshed.status).toBe(200);
  });
});

describe('CORS multi-origin dan origin null (APK)', () => {
  it('preflight origin kedua APP_ORIGIN diizinkan dengan credentials', async () => {
    const res = await request(app)
      .options('/sync/push')
      .set('Origin', SECOND_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,x-refresh-token,x-kasir-client');
    expect(res.headers['access-control-allow-origin']).toBe(SECOND_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-headers']).toContain('X-Refresh-Token');
    expect(res.headers['access-control-allow-headers']).toContain('X-Kasir-Client');
  });

  it("preflight origin 'null' diizinkan tanpa credentials", async () => {
    const res = await request(app)
      .options('/sync/push')
      .set('Origin', 'null')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.headers['access-control-allow-origin']).toBe('null');
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('origin asing tidak diberi header CORS', async () => {
    const res = await request(app)
      .get('/auth/setup-status')
      .set('Origin', 'https://jahat.example.com');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('request aktual dari origin web pertama dan null membawa ACAO', async () => {
    const web = await request(app).get('/auth/setup-status').set('Origin', WEB_ORIGIN);
    expect(web.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    expect(web.headers['access-control-allow-credentials']).toBe('true');
    const apk = await request(app).get('/auth/setup-status').set('Origin', 'null');
    expect(apk.headers['access-control-allow-origin']).toBe('null');
    expect(apk.headers['access-control-allow-credentials']).toBeUndefined();
  });
});
