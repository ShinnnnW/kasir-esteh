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
 * Integration test endpoint auth melawan PostgreSQL asli (embedded-postgres,
 * khusus test) + migrasi Prisma yang sama dengan produksi.
 * Catatan: PostgreSQL menolak jalan sebagai root, jadi di VM ini test
 * dijalankan sebagai user non-root (nobody) dari salinan folder backend.
 */

const OWNER = {
  shopName: 'Es Teh Kita',
  fullName: 'Rina Pemilik',
  email: 'Pemilik@Toko.com',
  password: 'teh-melati-ungu-42',
};
const CASHIER = {
  fullName: 'Dodi Kasir',
  email: 'dodi@toko.com',
  password: 'sementara-dodi-99',
};

let pg: EmbeddedPostgres;
let app: Express;
let prisma: PrismaClient;
let hashOpaqueToken: (t: string) => string;

let ownerAccess = '';
let ownerCookie = '';
let cashierId = '';
let cashierAccess = '';
let cashierCookie = '';

function refreshCookieFrom(res: request.Response): string {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = (header ?? []).find((c) => c.startsWith('refresh_token='));
  if (!cookie) throw new Error('cookie refresh_token tidak ada di respons');
  return cookie.split(';')[0];
}

function rawSetCookie(res: request.Response): string {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  return (header ?? []).join(' | ');
}

beforeAll(async () => {
  // Binary embedded-postgres butuh lib bawaannya (libpq, ICU) di
  // LD_LIBRARY_PATH pada sebagian mesin; aman bila foldernya tidak ada.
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
      databaseDir: mkdtempSync(path.join(tmpdir(), 'kasir-pg-')),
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
    // embedded-postgres memaksa locale en_US.UTF-8; di mesin tanpa locale
    // itu initdb gagal. Ulangi dengan locale C.utf8 (flag terakhir menang).
    pg = makePg(['--lc-messages=C.utf8', '--encoding=UTF8', '--locale=C.utf8']);
    await pg.initialise();
  }
  await pg.start();
  await pg.createDatabase('kasir_test');

  process.env.DATABASE_URL = `postgresql://kasir:kasir-test@localhost:${port}/kasir_test`;
  process.env.DIRECT_URL = process.env.DATABASE_URL;

  const backendRoot = path.join(__dirname, '..');
  // Di VM ini unduhan engine Prisma lewat node gagal (proxy), engine
  // dipasang manual; arahkan Prisma ke file itu bila ada. Di mesin normal
  // file ini ada juga hasil postinstall, jadi aman.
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
  const tokensModule = await import('../src/modules/auth/tokens');
  app = appModule.createApp();
  prisma = prismaModule.prisma;
  hashOpaqueToken = tokensModule.hashOpaqueToken;
});

afterAll(async () => {
  await prisma?.$disconnect().catch(() => undefined);
  await pg?.stop().catch(() => undefined);
});

describe('setup pemilik pertama', () => {
  it('setup-status awal needsSetup=true', async () => {
    const res = await request(app).get('/auth/setup-status');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ needsSetup: true });
  });

  it('dua setup-owner bersamaan hanya menghasilkan satu toko', async () => {
    const [a, b] = await Promise.all([
      request(app).post('/auth/setup-owner').send(OWNER),
      request(app)
        .post('/auth/setup-owner')
        .send({ ...OWNER, shopName: 'Toko Saingan', email: 'saingan@toko.com' }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.message).toBe(
      'Toko sudah terdaftar. Masuk dengan akun pemilik.',
    );
    expect(await prisma.shop.count()).toBe(1);

    const winner = a.status === 201 ? a : b;
    // Pemenang bisa siapa saja; pakai kredensial pemenang untuk lanjut.
    // (Di praktiknya yang pertama masuk transaksi yang menang.)
    if (winner === b) {
      OWNER.email = 'saingan@toko.com';
      OWNER.shopName = 'Toko Saingan';
    }
    ownerAccess = winner.body.accessToken;
    ownerCookie = refreshCookieFrom(winner);
    expect(winner.body.user.role).toBe('OWNER');
    expect(winner.body.user.mustChangePassword).toBe(false);
    expect(winner.body.shop.name).toBe(OWNER.shopName);
  });

  it('cookie refresh bertanda httpOnly, Secure, SameSite=Lax, Path=/auth', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(res.status).toBe(200);
    const setCookie = rawSetCookie(res);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/auth');
    ownerAccess = res.body.accessToken;
    ownerCookie = refreshCookieFrom(res);
  });

  it('setup-owner kedua ditolak 409 dengan pesan spec', async () => {
    const res = await request(app)
      .post('/auth/setup-owner')
      .send({ ...OWNER, email: 'lain@toko.com' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Toko sudah terdaftar. Masuk dengan akun pemilik.',
      },
    });
    const status = await request(app).get('/auth/setup-status');
    expect(status.body).toEqual({ needsSetup: false });
  });
});

describe('login', () => {
  it('error generik sama untuk email tidak ada vs password salah', async () => {
    const unknown = await request(app)
      .post('/auth/login')
      .send({ email: 'tidak-ada@toko.com', password: 'apapun-12345' });
    const wrong = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: 'password-salah-1' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    expect(unknown.body.error.message).toBe(
      'Email atau password salah. Periksa lagi atau pilih Lupa password.',
    );
    // Login benar sesudahnya mengosongkan hitungan gagal email pemilik.
    const ok = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email.toUpperCase(), password: OWNER.password });
    expect(ok.status).toBe(200); // email case-insensitive (lowercase)
    ownerAccess = ok.body.accessToken;
    ownerCookie = refreshCookieFrom(ok);
  });

  it('percobaan ke-6 email yang sama dalam 15 menit ditolak 429', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: OWNER.email, password: `salah-${i}-password` });
      expect(res.status).toBe(401);
    }
    const sixth = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.message).toBe(
      'Terlalu banyak percobaan. Coba lagi dalam beberapa menit.',
    );
    // Bersihkan catatan percobaan khusus test supaya skenario berikut
    // tidak ikut terkunci 15 menit.
    await prisma.loginAttempt.deleteMany({});
  });

  it('/me butuh token valid', async () => {
    expect((await request(app).get('/me')).status).toBe(401);
    const garbage = await request(app)
      .get('/me')
      .set('Authorization', 'Bearer bukan-token');
    expect(garbage.status).toBe(401);
    const ok = await request(app).get('/me').set('Authorization', `Bearer ${ownerAccess}`);
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe('OWNER');
    expect(ok.body.shop.name).toBe(OWNER.shopName);
  });
});

describe('refresh token: rotasi dan pemakaian ulang', () => {
  it('rotasi menerbitkan token baru; memakai ulang yang lama mencabut seluruh sesi', async () => {
    const login = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    const cookieA = refreshCookieFrom(login);

    const rotated = await request(app).post('/auth/refresh').set('Cookie', cookieA);
    expect(rotated.status).toBe(200);
    const cookieB = refreshCookieFrom(rotated);
    expect(cookieB).not.toBe(cookieA);
    expect(rotated.body.accessToken).toBeTruthy();

    // Pakai ulang token lama yang sudah dicabut -> 401 + semua sesi dicabut.
    const reuse = await request(app).post('/auth/refresh').set('Cookie', cookieA);
    expect(reuse.status).toBe(401);
    const afterReuse = await request(app).post('/auth/refresh').set('Cookie', cookieB);
    expect(afterReuse.status).toBe(401);

    // Login ulang tetap bisa.
    const relogin = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(relogin.status).toBe(200);
    ownerAccess = relogin.body.accessToken;
    ownerCookie = refreshCookieFrom(relogin);
  });

  it('refresh tanpa cookie ditolak 401; logout mencabut keluarga token', async () => {
    expect((await request(app).post('/auth/refresh')).status).toBe(401);
    const login = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    const cookie = refreshCookieFrom(login);
    const logout = await request(app).post('/auth/logout').set('Cookie', cookie);
    expect(logout.status).toBe(204);
    expect(rawSetCookie(logout)).toContain('refresh_token=;');
    const after = await request(app).post('/auth/refresh').set('Cookie', cookie);
    expect(after.status).toBe(401);
  });
});

describe('kelola kasir (khusus pemilik)', () => {
  it('pemilik membuat kasir mustChangePassword, email duplikat ditolak', async () => {
    const created = await request(app)
      .post('/cashiers')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send(CASHIER);
    expect(created.status).toBe(201);
    expect(created.body.cashier.mustChangePassword).toBe(true);
    expect(created.body.cashier.isActive).toBe(true);
    cashierId = created.body.cashier.id;

    const dup = await request(app)
      .post('/cashiers')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ ...CASHIER, email: 'DODI@toko.com' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe('Email sudah dipakai akun lain. Pakai email lain.');
  });

  it('password umum dan terlalu pendek ditolak dengan pesan tabel 11', async () => {
    const common = await request(app)
      .post('/cashiers')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ fullName: 'X', email: 'x@toko.com', password: 'password123' });
    expect(common.status).toBe(400);
    expect(common.body.error.message).toBe(
      'Password ini terlalu mudah ditebak. Pakai kombinasi lain.',
    );
    const short = await request(app)
      .post('/cashiers')
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ fullName: 'X', email: 'x@toko.com', password: 'abc' });
    expect(short.status).toBe(400);
    expect(short.body.error.message).toBe('Password minimal 8 karakter.');
  });

  it('kasir login lalu ditolak 403 di /cashiers', async () => {
    const login = await request(app)
      .post('/auth/login')
      .send({ email: CASHIER.email, password: CASHIER.password });
    expect(login.status).toBe(200);
    expect(login.body.user.mustChangePassword).toBe(true);
    cashierAccess = login.body.accessToken;
    cashierCookie = refreshCookieFrom(login);

    const list = await request(app)
      .get('/cashiers')
      .set('Authorization', `Bearer ${cashierAccess}`);
    expect(list.status).toBe(403);
    expect(list.body.error.message).toBe('Halaman ini hanya untuk pemilik.');

    const ownerList = await request(app)
      .get('/cashiers')
      .set('Authorization', `Bearer ${ownerAccess}`);
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.cashiers).toHaveLength(1);
  });

  it('pemilik tidak bisa menonaktifkan dirinya sendiri', async () => {
    const me = await request(app).get('/me').set('Authorization', `Bearer ${ownerAccess}`);
    const res = await request(app)
      .patch(`/cashiers/${me.body.user.id}/active`)
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ isActive: false });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(
      'Pemilik tidak bisa menonaktifkan akunnya sendiri.',
    );
  });
});

describe('ganti password', () => {
  it('access token lama mati, sesi lain dicabut, sesi saat ini lanjut', async () => {
    // Sesi kedua kasir (perangkat lain).
    const second = await request(app)
      .post('/auth/login')
      .send({ email: CASHIER.email, password: CASHIER.password });
    const secondCookie = refreshCookieFrom(second);

    const wrongOld = await request(app)
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${cashierAccess}`)
      .set('Cookie', cashierCookie)
      .send({ currentPassword: 'bukan-password-lama', newPassword: 'dodi-baru-ungu-7' });
    expect(wrongOld.status).toBe(401);

    const changed = await request(app)
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${cashierAccess}`)
      .set('Cookie', cashierCookie)
      .send({ currentPassword: CASHIER.password, newPassword: 'dodi-baru-ungu-7' });
    expect(changed.status).toBe(200);
    expect(changed.body.user.mustChangePassword).toBe(false);
    const newCookie = refreshCookieFrom(changed);
    CASHIER.password = 'dodi-baru-ungu-7';

    // Access token lama (tv lama) langsung tidak berlaku.
    const oldToken = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${cashierAccess}`);
    expect(oldToken.status).toBe(401);
    // Access token baru berlaku.
    cashierAccess = changed.body.accessToken;
    const newToken = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${cashierAccess}`);
    expect(newToken.status).toBe(200);
    // Sesi lain dicabut, sesi saat ini (cookie hasil rotasi) tetap bisa refresh.
    const otherSession = await request(app)
      .post('/auth/refresh')
      .set('Cookie', secondCookie);
    expect(otherSession.status).toBe(401);
    const currentSession = await request(app)
      .post('/auth/refresh')
      .set('Cookie', newCookie);
    expect(currentSession.status).toBe(200);
    cashierCookie = refreshCookieFrom(currentSession);
    cashierAccess = currentSession.body.accessToken;
  });
});

describe('nonaktifkan kasir', () => {
  it('sesi langsung mati dan login ditolak pesan nonaktif; aktifkan lagi bisa login', async () => {
    const off = await request(app)
      .patch(`/cashiers/${cashierId}/active`)
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.cashier.isActive).toBe(false);

    const me = await request(app).get('/me').set('Authorization', `Bearer ${cashierAccess}`);
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('ACCOUNT_INACTIVE');
    expect(me.body.error.message).toBe(
      'Akun ini sudah dinonaktifkan. Hubungi pemilik toko.',
    );

    const refresh = await request(app).post('/auth/refresh').set('Cookie', cashierCookie);
    expect(refresh.status).toBe(401);

    const login = await request(app)
      .post('/auth/login')
      .send({ email: CASHIER.email, password: CASHIER.password });
    expect(login.status).toBe(401);
    expect(login.body.error.code).toBe('ACCOUNT_INACTIVE');

    const on = await request(app)
      .patch(`/cashiers/${cashierId}/active`)
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ isActive: true });
    expect(on.status).toBe(200);
    const relogin = await request(app)
      .post('/auth/login')
      .send({ email: CASHIER.email, password: CASHIER.password });
    expect(relogin.status).toBe(200);
    cashierAccess = relogin.body.accessToken;
    cashierCookie = refreshCookieFrom(relogin);
  });

  it('reset password kasir oleh pemilik mencabut sesi dan wajib ganti lagi', async () => {
    const res = await request(app)
      .post(`/cashiers/${cashierId}/reset-password`)
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ password: 'sementara-baru-55' });
    expect(res.status).toBe(200);
    expect(res.body.cashier.mustChangePassword).toBe(true);

    const me = await request(app).get('/me').set('Authorization', `Bearer ${cashierAccess}`);
    expect(me.status).toBe(401);
    const refresh = await request(app).post('/auth/refresh').set('Cookie', cashierCookie);
    expect(refresh.status).toBe(401);

    const login = await request(app)
      .post('/auth/login')
      .send({ email: CASHIER.email, password: 'sementara-baru-55' });
    expect(login.status).toBe(200);
    expect(login.body.user.mustChangePassword).toBe(true);
    CASHIER.password = 'sementara-baru-55';
  });
});

describe('lupa & reset password pemilik', () => {
  it('respons forgot-password selalu sama untuk email ada/tidak/kasir', async () => {
    const expected = {
      message:
        'Jika email terdaftar, tautan reset sudah dikirim. Cek kotak masuk dan folder spam.',
    };
    for (const email of [OWNER.email, 'tidak-ada@toko.com', CASHIER.email]) {
      const res = await request(app).post('/auth/forgot-password').send({ email });
      expect(res.status).toBe(200);
      expect(res.body).toEqual(expected);
    }
    // Hanya pemilik yang dibuatkan token reset; kasir tidak.
    const owner = await prisma.user.findUnique({ where: { email: OWNER.email.toLowerCase() } });
    const cashier = await prisma.user.findUnique({ where: { email: CASHIER.email } });
    expect(
      await prisma.passwordResetToken.count({ where: { userId: owner!.id, usedAt: null } }),
    ).toBe(1);
    expect(
      await prisma.passwordResetToken.count({ where: { userId: cashier!.id } }),
    ).toBe(0);
  });

  it('token reset sekali pakai; token salah/kedaluwarsa ditolak pesan spec', async () => {
    const owner = await prisma.user.findUnique({
      where: { email: OWNER.email.toLowerCase() },
    });
    // Token yang "dikirim lewat email" disimulasikan dengan baris yang sama
    // persis seperti yang dibuat forgotPassword (hash SHA-256, 30 menit).
    const rawToken = 'token-reset-uji-' + 'a'.repeat(32);
    await prisma.passwordResetToken.create({
      data: {
        userId: owner!.id,
        tokenHash: hashOpaqueToken(rawToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    const expiredRaw = 'token-reset-kedaluwarsa-' + 'b'.repeat(32);
    await prisma.passwordResetToken.create({
      data: {
        userId: owner!.id,
        tokenHash: hashOpaqueToken(expiredRaw),
        expiresAt: new Date(Date.now() - 1000),
      },
    });

    const wrong = await request(app)
      .post('/auth/reset-password')
      .send({ token: 'token-ngawur', password: 'pemilik-baru-ungu-3' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.message).toBe(
      'Tautan reset sudah tidak berlaku. Minta tautan baru.',
    );

    const expired = await request(app)
      .post('/auth/reset-password')
      .send({ token: expiredRaw, password: 'pemilik-baru-ungu-3' });
    expect(expired.status).toBe(400);
    expect(expired.body.error.message).toBe(
      'Tautan reset sudah tidak berlaku. Minta tautan baru.',
    );

    const ok = await request(app)
      .post('/auth/reset-password')
      .send({ token: rawToken, password: 'pemilik-baru-ungu-3' });
    expect(ok.status).toBe(200);

    const reuse = await request(app)
      .post('/auth/reset-password')
      .send({ token: rawToken, password: 'pemilik-lain-ungu-4' });
    expect(reuse.status).toBe(400);

    // Sesi pemilik lama dicabut, password lama tidak bisa, baru bisa.
    const oldRefresh = await request(app).post('/auth/refresh').set('Cookie', ownerCookie);
    expect(oldRefresh.status).toBe(401);
    const oldLogin = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(oldLogin.status).toBe(401);
    OWNER.password = 'pemilik-baru-ungu-3';
    const newLogin = await request(app)
      .post('/auth/login')
      .send({ email: OWNER.email, password: OWNER.password });
    expect(newLogin.status).toBe(200);
    ownerAccess = newLogin.body.accessToken;
    ownerCookie = refreshCookieFrom(newLogin);
  });
});
