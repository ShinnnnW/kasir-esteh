import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import type { PrismaClient } from '@prisma/client';

/**
 * Handler serverless Vercel (src/serverless.ts) diuji lewat HTTP nyata:
 * request /api/* harus sampai ke rute Express yang sama seperti Docker
 * (awalan /api dipotong handler), termasuk auth + sync push/pull.
 * Database PostgreSQL asli embedded + migrasi produksi, pola sama
 * seperti sync.integration.test.ts. Di VM test jalan sebagai nobody.
 */

const OWNER = {
  shopName: 'Es Teh Kita',
  fullName: 'Rina Pemilik',
  email: 'pemilik@toko.com',
  password: 'kata-sandi-kuat-123',
};
const T0 = Date.UTC(2026, 11, 17, 2, 0, 0);

let pg: EmbeddedPostgres;
let server: Server;
let base = '';
let prisma: PrismaClient;
let access = '';

async function call(
  method: string,
  urlPath: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

beforeAll(async () => {
  process.env.APP_ORIGIN = 'https://kasir-es-teh-github.vercel.app';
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
      databaseDir: mkdtempSync(path.join(tmpdir(), 'kasir-serverless-pg-')),
      user: 'kasir',
      password: 'kasir-test',
      port,
      persistent: false,
      initdbFlags,
      onLog: () => undefined,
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
  await pg.createDatabase('kasir_serverless_test');
  process.env.DATABASE_URL = `postgresql://kasir:kasir-test@localhost:${port}/kasir_serverless_test`;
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

  const handlerModule = await import('../src/serverless');
  const prismaModule = await import('../src/lib/prisma');
  prisma = prismaModule.prisma;
  server = createServer((req, res) => {
    void handlerModule.default(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(async () => {
  server?.close();
  await prisma?.$disconnect().catch(() => undefined);
  await pg?.stop().catch(() => undefined);
});

describe('handler serverless di bawah /api', () => {
  it('GET /api/health ok dan /api/auth/setup-status needsSetup', async () => {
    const health = await call('GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
    const status = await call('GET', '/api/auth/setup-status');
    expect(status.status).toBe(200);
    expect(status.body).toEqual({ needsSetup: true });
  });

  it('setup-owner lewat /api memberi cookie refresh SameSite=Lax, tanpa token di body', async () => {
    const res = await call('POST', '/api/auth/setup-owner', OWNER, {
      origin: 'https://kasir-es-teh-github.vercel.app',
    });
    expect(res.status).toBe(201);
    expect(res.body.refreshToken).toBeUndefined();
    access = res.body.accessToken;
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');
  });

  it('sync push lalu pull lewat /api melihat order yang sama', async () => {
    const push = await call(
      'POST',
      '/api/sync/push',
      {
        deviceId: 'device-web',
        categories: [{ id: 'cat-teh', name: 'Teh', updatedAt: T0 }],
        products: [
          {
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
          },
        ],
        orders: [
          {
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
          },
        ],
      },
      { authorization: `Bearer ${access}` },
    );
    expect(push.status).toBe(200);
    const pull = await call('GET', '/api/sync/pull?since=0', undefined, {
      authorization: `Bearer ${access}`,
    });
    expect(pull.status).toBe(200);
    const orderChange = pull.body.changes.find(
      (c: { entityType: string }) => c.entityType === 'order',
    );
    expect(orderChange?.payload?.id).toBe('order-1');
    const productChanges = pull.body.changes.filter(
      (c: { entityType: string }) => c.entityType === 'product',
    );
    expect(productChanges.at(-1)?.payload?.stock).toBe(8);
  });

  it('rute tidak dikenal di bawah /api tetap 404 JSON', async () => {
    const res = await call('GET', '/api/tidak-ada');
    expect(res.status).toBe(404);
  });
});
