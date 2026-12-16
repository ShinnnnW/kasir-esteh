# Backend Auth Kasir Es Teh

Node 22 + TypeScript + Express + Prisma + PostgreSQL 16.
Spec: `SPEC-Login-Kasir-Esteh` bagian 2, 5, 8–12, 14.

## Deploy (disarankan)

Dari root proyek (folder yang berisi `docker-compose.yml`):

1. Salin `backend/.env.example` menjadi `.env` di root, isi `JWT_SECRET`
   (`openssl rand -base64 48`), `POSTGRES_PASSWORD`, `DOMAIN`, `APP_ORIGIN`,
   dan SMTP bila ada.
2. Build frontend sampai folder `dist/` di root ada.
3. `docker compose up -d --build`

Caddy menyajikan frontend + meneruskan `/auth`, `/me`, `/cashiers`,
`/health` ke API dalam satu domain HTTPS, jadi cookie refresh
`SameSite=Lax` langsung bekerja. Migrasi Prisma jalan otomatis sebelum
API start. Backup harian: `sh backend/scripts/backup-db.sh` (jadwalkan
dengan cron, salin hasilnya ke luar server, uji pulih sekali).

## Dev lokal

```sh
cp .env.example .env   # sesuaikan DATABASE_URL ke PostgreSQL lokal
npm install
npx prisma migrate deploy
npm run dev
```

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run build` / `npm start` | Build TypeScript / jalankan hasil build |
| `npm run typecheck` | Cek tipe |
| `npm test` | Unit + integration test (PostgreSQL embedded khusus test) |
| `npm run prisma:migrate` | `prisma migrate deploy` |
| `npm run reset-owner-password -- email@toko.com` | Reset password pemilik dari server (perlu build dulu; di Docker: `docker compose exec api npm run reset-owner-password -- email@toko.com`) |

## Catatan desain

- Email dinormalisasi lowercase di aplikasi + unique biasa (bukan citext),
  perilaku case-insensitive sama, tanpa ekstensi tambahan.
- Refresh token: rotasi tiap refresh; token hasil rotasi yang dipakai
  ulang mencabut seluruh sesi user. Pencabutan administratif (ganti/reset
  password, nonaktifkan, logout) menghapus baris token supaya perangkat
  lain yang sah tidak memicu deteksi pencurian.
- Ganti password: sesi lain dicabut, sesi saat ini dirotasi dan menerima
  access token + cookie refresh baru dalam respons.
- Login akun nonaktif dengan password benar: 401 `ACCOUNT_INACTIVE`
  pesan "Akun ini sudah dinonaktifkan. Hubungi pemilik toko." Password
  salah / email tidak ada: error generik yang sama persis.
- Tautan reset email: `APP_ORIGIN/reset-password?token=...`, hanya untuk
  OWNER aktif; respons forgot-password selalu sama. Tanpa SMTP tidak ada
  email terkirim (log server tanpa token), pakai script reset di atas.
- `COOKIE_SAMESITE=none` hanya untuk frontend/API beda domain;
  `COOKIE_DOMAIN=.tokoku.com` untuk subdomain app/api.
