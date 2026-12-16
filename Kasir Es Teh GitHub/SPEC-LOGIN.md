# SPEC: Login Awal Aplikasi Kasir Es Teh (Backend Sendiri)

Tambahan untuk `SPEC-Kasir-Esteh.md`. Dokumen ini mencakup **login, peran pengguna, penjaga akses, dan backend auth buatan sendiri**. Fitur kasir (stok, pesanan, pembayaran, riwayat) tetap mengikuti spec utama. Tampilan memakai token desain di bagian 3.3 spec utama, jangan buat warna atau font baru.

Karena backend dibuat sendiri, semua hal keamanan (hash password, sesi, reset password, pembatasan percobaan) menjadi tanggung jawab kode kita. Ikuti bagian 8 dengan teliti; jangan diganti dengan cara yang lebih singkat.

---

## 1. Tujuan

- Hanya orang yang punya akun yang bisa membuka aplikasi.
- Dua peran: **Pemilik** dan **Kasir**, dengan hak akses berbeda.
- Setelah login sekali, aplikasi tetap bisa dipakai **tanpa internet**.
- Pemilik bisa menambah dan menonaktifkan akun kasir sendiri.

## 2. Keputusan Teknis

| Hal | Pilihan |
|---|---|
| Runtime & bahasa | Node.js 22 + TypeScript |
| Framework API | Express (atau Fastify; struktur sama) |
| Database | PostgreSQL 16 |
| Akses database | Prisma (migrasi + query bertipe) |
| Hash password | **argon2id** (paket `argon2`) |
| Validasi input | zod |
| Header keamanan | helmet |
| Pembatasan percobaan | express-rate-limit (+ penghitung per email di database) |
| Email (reset password) | SMTP lewat nodemailer (Resend/Brevo/Gmail SMTP) |
| Deploy | Docker Compose: `api`, `postgres`, `caddy` (HTTPS otomatis) |
| Hosting | VPS kecil (1 vCPU/1 GB cukup) atau Railway/Render |

Frontend (React PWA) memanggil API lewat HTTPS. Data kasir (produk, stok, order) **tetap di IndexedDB perangkat**; server hanya menyimpan akun dan sesi. Sinkronisasi data antar HP adalah pekerjaan terpisah (Fase G).

### Domain dan cookie

Frontend dan API harus berada di **domain induk yang sama** (misal `app.tokoku.com` dan `api.tokoku.com`) supaya cookie refresh `SameSite=Lax` berfungsi tanpa trik. Kalau terpaksa beda domain, pakai `SameSite=None; Secure` dan batasi CORS ke satu origin.

## 3. Peran dan Hak Akses

| Fitur | Pemilik | Kasir |
|---|---|---|
| Home, tambah ke pesanan, bayar, batal | Ya | Ya |
| Riwayat order | Ya | Ya, hanya order miliknya hari ini |
| Riwayat uang masuk dan total | Ya | Tidak |
| Tambah stok (restock) | Ya | Ya |
| Buat produk baru, ubah harga, hapus produk | Ya | Tidak |
| Pengaturan (QR DANA, nama toko, kategori, backup) | Ya | Tidak |
| Kelola akun kasir | Ya | Tidak |

Menu yang tidak boleh diakses disembunyikan dari rail, dan rutenya tetap dijaga (kalau URL diketik langsung, arahkan ke Home dengan pesan "Halaman ini hanya untuk pemilik."). Tabel ini usulan awal; simpan di satu file `permissions.ts` di frontend **dan** di middleware backend.

## 4. Alur dan Layar

### 4.1 Pertama kali dipakai

Frontend memanggil `GET /auth/setup-status`.
- `{ "needsSetup": true }` → layar **Buat akun pemilik**.
- `{ "needsSetup": false }` → layar **Masuk**.

**Buat akun pemilik**: nama toko, nama pemilik, email, password, ulangi password. Tombol "Buat akun". Hanya bisa dipakai sekali; setelah toko ada, server menolak dengan pesan "Toko sudah terdaftar. Masuk dengan akun pemilik."

### 4.2 Masuk

Satu kartu di tengah halaman, latar Es, kartu Kertas (radius 20, garis 1px, tanpa bayangan besar).

```
        ┌────────────────────────────┐
        │  Nama Toko                 │  28px, bobot 700
        │  Masuk untuk mulai jualan  │  14px, teks sekunder
        │                            │
        │  Email                     │
        │  [______________________]  │
        │  Password                  │
        │  [______________] [mata]   │
        │                            │
        │  [        Masuk         ]  │  Daun Teh, lebar penuh
        │  Lupa password?            │  tautan kecil
        └────────────────────────────┘
```

- Tombol "Masuk" nonaktif sampai kedua field terisi; saat proses tampil "Memeriksa akun" dan tidak bisa diklik dua kali.
- Setelah berhasil: ke Home (atau halaman yang tadi dibuka).
- Pesan error **selalu sama** untuk email salah maupun password salah.
- Tidak ada tombol "Daftar" di layar ini.
- Kalau `mustChangePassword = true`, setelah login langsung diarahkan ke layar **Ganti password** dan menu lain terkunci sampai selesai.

### 4.3 Lupa password

- Pemilik: isi email → "Kirim tautan reset". Hasil selalu sama: "Jika email terdaftar, tautan reset sudah dikirim. Cek kotak masuk dan folder spam."
- Kasir: tidak memakai email; kasir meminta pemilik mereset (4.5).
- Halaman tujuan tautan: form password baru dan ulangi password.
- Kalau SMTP belum diatur, pemilik bisa reset lewat perintah server: `npm run reset-owner-password -- email@toko.com` (dijalankan oleh yang punya akses ke server).

### 4.4 Keluar

Ikon "Keluar" di bagian bawah rail (semua peran). Konfirmasi hanya kalau ada pesanan belum dibayar: "Ada pesanan yang belum dibayar. Pesanan akan hilang kalau keluar. Tetap keluar?" Tombol "Keluar" dan "Kembali".

### 4.5 Kelola kasir (hanya pemilik)

Halaman di Pengaturan. Daftar: nama, email, status (aktif/nonaktif), login terakhir.
- **Tambah kasir**: nama, email, password sementara. Kasir wajib ganti password saat login pertama (`mustChangePassword`).
- **Nonaktifkan / aktifkan**: akun nonaktif tidak bisa login dan semua sesinya dicabut seketika. Akun tidak dihapus supaya riwayat order tetap mengacu ke nama kasir.
- **Reset password kasir**: pemilik mengisi password sementara baru; sesi lama kasir dicabut.
- Pemilik tidak bisa menonaktifkan akunnya sendiri.

### 4.6 Ganti password

Di Pengaturan: password lama, password baru, ulangi. Setelah berhasil, semua sesi lain akun itu dicabut.

## 5. Desain Token dan Sesi

Memakai dua token:

| Token | Bentuk | Umur | Disimpan di |
|---|---|---|---|
| **Access token** | JWT (HS256 atau EdDSA), isi: `sub` (user id), `role`, `shopId`, `tv` (token version) | 15 menit | Memori JavaScript (bukan localStorage) |
| **Refresh token** | String acak 32 byte | 30 hari, dengan rotasi | Cookie `httpOnly; Secure; SameSite=Lax; Path=/auth`; di database hanya disimpan **hash SHA-256**-nya |

Aturan:
1. Saat app dibuka, frontend memanggil `POST /auth/refresh` (cookie ikut terkirim) untuk mendapat access token baru.
2. **Rotasi:** setiap refresh menerbitkan refresh token baru dan mencabut yang lama. Kalau token yang sudah dicabut dipakai lagi (tanda dicuri), cabut **seluruh keluarga token** milik user itu dan paksa login ulang.
3. Setiap request terautentikasi memeriksa tanda tangan JWT, dan `tv` harus sama dengan `users.token_version`. Menonaktifkan akun, ganti password, atau reset password menaikkan `token_version`, sehingga access token lama langsung tidak berlaku.
4. Tidak ada token di localStorage atau URL.

## 6. Perilaku Offline

Karena cookie refresh dan access token tidak bisa diperbarui tanpa internet:

- Setelah login berhasil, simpan **profil ringan** (nama, peran, nama toko, waktu verifikasi terakhir) di IndexedDB.
- Saat app dibuka **tanpa internet** dan profil lokal ada serta verifikasi terakhir masih dalam **14 hari**, langsung masuk ke aplikasi (mode offline). Fitur kasir hanya memakai data lokal, jadi tidak butuh token.
- Saat internet kembali, jalankan refresh di latar belakang. Kalau server menjawab akun nonaktif atau token ditolak, keluarkan pengguna dan tampilkan: "Akun ini sudah dinonaktifkan. Hubungi pemilik toko."
- Offline lebih dari 14 hari: minta login ulang begitu online.
- Belum pernah login di perangkat itu dan offline: "Butuh internet untuk masuk pertama kali. Sambungkan lalu coba lagi."

Catatan jujur untuk pemilik: mode offline hanya mempercayai profil di perangkat. Artinya akun yang baru dinonaktifkan baru terkeluar saat perangkatnya online lagi. Itu kompromi yang diterima untuk kasir offline.

## 7. Kunci Layar Otomatis (opsional, aktif secara default)

Setelah **5 menit** tanpa aktivitas, tampil layar kunci berisi nama pengguna dan kolom password. Pesanan aktif tidak hilang. Membuka kunci memverifikasi password ke server saat online, dan saat offline membandingkan dengan **hash verifikasi lokal** (argon2 di browser lewat `hash-wasm`) yang dibuat saat login terakhir. Pemilik bisa mengubah durasi atau mematikannya di Pengaturan.

## 8. Keamanan (wajib, jangan dilewati)

**Password**
1. Hash dengan **argon2id** (parameter awal: memory 19 MiB, iterasi 2, paralelisme 1; naikkan sesuai kemampuan server).
2. Minimal 8 karakter, maksimal 128. Tolak daftar password sangat umum (bawaan, ±1000 entri).
3. Jangan pernah mencatat password di log atau respons error.

**Login**
4. Saat email tidak ditemukan, tetap jalankan verifikasi argon2 terhadap hash palsu agar waktu respons tidak membocorkan keberadaan email.
5. Batasi percobaan: maksimal 5 gagal per email per 15 menit **dan** 20 per IP per 15 menit. Setelah terlewati balas HTTP 429 "Terlalu banyak percobaan. Coba lagi dalam beberapa menit."
6. Pesan error login sama untuk semua kegagalan; status 401.

**Reset password**
7. Token reset: 32 byte acak, simpan hash SHA-256, berlaku **30 menit**, sekali pakai. Setelah dipakai, naikkan `token_version` dan cabut semua refresh token.
8. Respons "kirim tautan reset" selalu sama dan berwaktu mirip, baik email ada maupun tidak.

**API dan transport**
9. HTTPS wajib (Caddy); aktifkan HSTS lewat helmet.
10. CORS hanya mengizinkan origin frontend resmi, `credentials: true`.
11. Validasi semua body dengan zod; batasi ukuran body (misal 10 KB untuk endpoint auth).
12. Semua query lewat Prisma (parameterized); dilarang menyusun SQL dari string input.
13. Cek peran **di server** pada setiap endpoint (middleware `requireRole`). Menyembunyikan menu di UI saja tidak cukup.
14. Endpoint pendaftaran pemilik dilindungi dua lapis: pemeriksaan "belum ada toko" di dalam transaksi database, dan batasan unik pada tabel `shops` (lihat skema). Dua permintaan bersamaan tidak boleh menghasilkan dua toko.
15. Rahasia (`JWT_SECRET`, `DATABASE_URL`, kredensial SMTP) hanya di environment server; jangan masuk repositori.
16. Backup database harian (`pg_dump`) disimpan di luar server yang sama, dan **uji pemulihannya** sekali.

## 9. Model Data (PostgreSQL)

```sql
create table shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  singleton boolean not null default true unique check (singleton),  -- hanya boleh satu toko
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id),
  full_name text not null,
  email citext not null unique,
  password_hash text not null,
  role text not null check (role in ('OWNER','CASHIER')),
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  token_version integer not null default 0,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

create table refresh_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  family_id uuid not null,               -- satu keluarga per login perangkat
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  user_agent text
);

create table password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table login_attempts (
  id bigserial primary key,
  email citext,
  ip inet,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index on login_attempts (email, created_at);
create index on login_attempts (ip, created_at);
```

Perlu ekstensi `citext` dan `pgcrypto` (atau `gen_random_uuid` bawaan PG 13+). Bersihkan token kedaluwarsa dan `login_attempts` lama (> 30 hari) lewat tugas terjadwal harian.

Order di perangkat menyimpan `cashierId` dan `cashierName` (snapshot) supaya Riwayat menampilkan siapa yang melayani. Tambahkan field itu ke `Order` di spec utama.

## 10. Endpoint API

Semua balasan JSON. Kesalahan: `{ "error": { "code": "...", "message": "..." } }` dengan `message` dalam bahasa antarmuka.

| Method & path | Akses | Fungsi |
|---|---|---|
| `GET /auth/setup-status` | publik | `{ needsSetup: boolean }` |
| `POST /auth/setup-owner` | publik, hanya jika belum ada toko | Buat toko + pemilik, langsung login |
| `POST /auth/login` | publik, dibatasi | Verifikasi, set cookie refresh, kembalikan access token + profil |
| `POST /auth/refresh` | cookie refresh | Rotasi refresh token, kembalikan access token baru + profil |
| `POST /auth/logout` | cookie refresh | Cabut keluarga token, hapus cookie |
| `POST /auth/forgot-password` | publik, dibatasi | Kirim tautan reset (respons selalu sama) |
| `POST /auth/reset-password` | token reset | Set password baru |
| `POST /auth/change-password` | login | Ganti password (butuh password lama) |
| `GET /me` | login | Profil saat ini |
| `GET /cashiers` | pemilik | Daftar kasir |
| `POST /cashiers` | pemilik | Buat kasir (`mustChangePassword = true`) |
| `PATCH /cashiers/:id/active` | pemilik | Aktifkan/nonaktifkan, naikkan `token_version`, cabut sesi |
| `POST /cashiers/:id/reset-password` | pemilik | Set password sementara baru |

Bentuk balasan login:

```json
{
  "accessToken": "eyJ...",
  "user": { "id": "...", "fullName": "Rina", "role": "CASHIER", "mustChangePassword": false },
  "shop": { "name": "Es Teh Kita" }
}
```

## 11. Teks Antarmuka

Mengikuti aturan 3.4 spec utama (kalimat biasa, kata kerja aktif, tanpa tanda seru, error menyebut cara memperbaiki).

| Konteks | Teks |
|---|---|
| Judul layar masuk | "Masuk untuk mulai jualan" |
| Tombol masuk | Masuk |
| Status saat proses | "Memeriksa akun" |
| Tautan | Lupa password? |
| Buat akun pemilik | Judul "Buat akun pemilik", tombol "Buat akun" |
| Password tidak sama | "Password dan ulangi password harus sama." |
| Password terlalu pendek | "Password minimal 8 karakter." |
| Password terlalu umum | "Password ini terlalu mudah ditebak. Pakai kombinasi lain." |
| Email tidak valid | "Format email belum benar. Contoh: nama@email.com" |
| Toko sudah ada | "Toko sudah terdaftar. Masuk dengan akun pemilik." |
| Login gagal | "Email atau password salah. Periksa lagi atau pilih Lupa password." |
| Terlalu banyak percobaan | "Terlalu banyak percobaan. Coba lagi dalam beberapa menit." |
| Offline, belum pernah login | "Butuh internet untuk masuk pertama kali. Sambungkan lalu coba lagi." |
| Server tidak terjangkau saat login | "Server tidak bisa dihubungi. Periksa internet lalu coba lagi." |
| Akun nonaktif | "Akun ini sudah dinonaktifkan. Hubungi pemilik toko." |
| Halaman khusus pemilik | "Halaman ini hanya untuk pemilik." |
| Reset terkirim | "Jika email terdaftar, tautan reset sudah dikirim. Cek kotak masuk dan folder spam." |
| Tautan reset kedaluwarsa | "Tautan reset sudah tidak berlaku. Minta tautan baru." |
| Wajib ganti password | "Ganti password sementara sebelum mulai jualan." |
| Kasir ditambah | Toast "Akun kasir Rina dibuat" |
| Kasir dinonaktifkan | Toast "Akun kasir Rina dinonaktifkan" |
| Daftar kasir kosong | "Belum ada kasir. Tambah akun kasir supaya bisa berbagi tugas." |
| Layar kunci | "Layar terkunci. Masukkan password untuk lanjut." |

## 12. Struktur Proyek

```
backend/
  src/
    app.ts                  // express, helmet, cors, rate limit
    server.ts
    config/env.ts           // validasi env dengan zod
    modules/
      auth/
        auth.routes.ts
        auth.service.ts     // login, refresh (rotasi), logout, reset
        password.ts         // argon2 hash/verify, cek password umum
        tokens.ts           // JWT + refresh token
      cashiers/
        cashiers.routes.ts
        cashiers.service.ts
    middleware/
      requireAuth.ts        // cek JWT + token_version + is_active
      requireRole.ts
      errorHandler.ts
    lib/
      prisma.ts
      mailer.ts
    jobs/cleanup.ts         // hapus token/percobaan lama
  prisma/schema.prisma
  scripts/reset-owner-password.ts
  Dockerfile
docker-compose.yml          // api + postgres + caddy
Caddyfile
frontend/src/features/auth/
  AuthProvider.tsx          // sesi, profil, status offline, refresh otomatis
  RequireAuth.tsx
  RequireRole.tsx
  permissions.ts
  api.ts                    // fetch wrapper: pasang access token, coba refresh saat 401
  pages/ Login, SetupOwner, ForgotPassword, ResetPassword, ChangePassword, LockScreen
  manage-cashiers/ CashierList, CashierForm
```

Variabel lingkungan backend: `DATABASE_URL`, `JWT_SECRET` (minimal 32 byte acak), `APP_ORIGIN`, `COOKIE_DOMAIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Frontend: `VITE_API_URL`. Jangan commit file `.env`.

## 13. Rencana Kerja per Fase

**Fase A: Fondasi backend**
- Proyek Node + TS, Prisma + skema, Docker Compose (api, postgres), validasi env, `errorHandler`, helmet, CORS.

**Fase B: Login dan sesi**
- `password.ts`, `tokens.ts`, endpoint login/refresh/logout dengan rotasi dan deteksi pemakaian ulang, `requireAuth`, `/me`.

**Fase C: Akun pemilik pertama**
- `setup-status`, `setup-owner` dengan transaksi dan batasan unik, uji dua permintaan bersamaan.

**Fase D: Frontend masuk/keluar**
- `AuthProvider`, layar Masuk dan Buat akun pemilik, `RequireAuth`, tombol Keluar, profil offline di IndexedDB.

**Fase E: Peran dan kelola kasir**
- `requireRole`, `permissions.ts`, menyembunyikan menu, endpoint dan halaman Kelola kasir, ganti password wajib, `cashierId/cashierName` di Order.

**Fase F: Pelengkap**
- Lupa/reset password (SMTP + skrip reset), ganti password, pembatasan percobaan, kunci layar, batas offline 14 hari.

**Fase G: Produksi**
- Caddy + HTTPS, backup harian dan uji pulih, tugas pembersihan, uji keamanan bagian 14.

**Fase H (terpisah, opsional): Sinkronisasi data antar perangkat**
- Pindahkan produk, stok, dan order ke server dengan antrean sinkron offline. Baru berguna kalau ada lebih dari satu HP kasir.

## 14. Kriteria Selesai

**Fungsi**
- [ ] Saat belum ada toko hanya layar Buat akun pemilik yang tampil; setelah toko ada, pendaftaran ditolak.
- [ ] Tidak bisa membuka halaman kasir tanpa login.
- [ ] Login benar masuk ke Home; login salah menampilkan pesan yang sama untuk email salah dan password salah.
- [ ] Setelah login, aplikasi bisa dibuka dan dipakai dalam mode pesawat sampai 14 hari.
- [ ] Kasir tidak melihat menu Uang masuk dan Pengaturan, tidak bisa membuat/mengubah produk lewat menu maupun URL langsung, dan API menolak dengan 403.
- [ ] Pemilik bisa menambah, menonaktifkan, mengaktifkan, dan mereset password kasir; kasir baru wajib ganti password.
- [ ] Akun kasir yang dinonaktifkan langsung ditolak oleh API dan terkeluar saat perangkat online lagi.
- [ ] Lupa password pemilik mengirim tautan reset yang berlaku 30 menit dan hanya bisa dipakai sekali.
- [ ] Kunci layar muncul setelah 5 menit tidak aktif tanpa menghilangkan pesanan aktif.
- [ ] Order baru mencatat nama kasir dan tampil di Riwayat.

**Keamanan (uji satu per satu)**
- [ ] Password tersimpan sebagai hash argon2id; tidak ada password di log.
- [ ] Percobaan login ke-6 dalam 15 menit pada email yang sama ditolak 429.
- [ ] Waktu respons login untuk email yang tidak ada dan password salah tidak berbeda mencolok.
- [ ] Memakai ulang refresh token lama mencabut seluruh sesi user itu.
- [ ] Access token lama tidak berlaku setelah password diganti atau akun dinonaktifkan.
- [ ] Dua permintaan `setup-owner` bersamaan hanya menghasilkan satu toko.
- [ ] Tidak ada token di localStorage; cookie refresh bertanda `httpOnly`, `Secure`, `SameSite`.
- [ ] Rahasia tidak ada di repositori maupun kode frontend.
- [ ] Backup database bisa dipulihkan di mesin lain.

**Tampilan**
- [ ] Semua teks sesuai tabel bagian 11; tampilan memakai token desain spec utama.

## 15. Di Luar Cakupan

Login lewat Google/WhatsApp/OTP, verifikasi dua langkah, banyak toko per pemilik, peran tambahan (manajer), log aktivitas rinci, sinkronisasi data (Fase H).

## 16. Hal yang Perlu Diputuskan Pemilik

1. Hosting di mana (VPS sendiri atau Railway/Render) dan sudah punya domain? Cookie sesi butuh frontend dan API di domain induk yang sama.
2. Layanan email untuk reset password apa (Resend, Brevo, Gmail SMTP)? Kalau tidak ada, pakai skrip reset lewat server saja.
3. Hak akses kasir di bagian 3 sudah sesuai, atau ada yang perlu dibuka/ditutup?
4. Kasir login dengan email atau lebih nyaman username/nomor HP?
5. Perlu kunci layar otomatis, dan berapa menit?
6. Siapa yang akan merawat server (update, backup, memantau)? Ini beban yang tidak ada kalau memakai layanan auth siap pakai.
