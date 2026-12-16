// Environment khusus test, diisi sebelum modul aplikasi diimpor.
// DATABASE_URL asli ditimpa integration test dengan embedded-postgres.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-0123456789';
process.env.APP_ORIGIN = process.env.APP_ORIGIN ?? 'http://localhost:5173';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://kasir:kasir@localhost:5432/kasir_test';
// Migrasi memakai DIRECT_URL (lihat schema.prisma); di test samakan saja.
process.env.DIRECT_URL = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
process.env.COOKIE_SAMESITE = 'lax';
process.env.COOKIE_SECURE = 'true';
delete process.env.SMTP_HOST;
delete process.env.MAIL_FROM;
