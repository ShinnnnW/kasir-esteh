# Deploy backend akun & sync ke Render + Neon (gratis, tanpa kartu)

Panduan ini untuk **backend akun & sync** di folder `backend/`.
Backend ini yang membuat data kasir (produk, stok, kode diskon,
riwayat order, pengaturan toko/QRIS) sama di web device mana pun dan
di APK, setelah login dengan akun yang sama. Aplikasi kasirnya sendiri
tetap jalan offline; tanpa backend ini, data tiap device
sendiri-sendiri seperti sebelumnya.

Urutan lengkapnya: **Neon** (database) → **GitHub** (repo berisi
proyek ini, yang juga dipakai Vercel untuk web kasir) → **Render**
(backend) → isi alamat server di aplikasi web & APK → buat akun
pemilik pertama → login akun yang sama di device lain.

Kenapa Render + Neon:

- **Render gratis**: menjalankan backend (Docker) tanpa kartu kredit.
- **Neon gratis**: database PostgreSQL yang tidak kedaluwarsa.
  Database gratisnya Render sengaja **tidak** dipakai karena
  kedaluwarsa 30 hari lalu dihapus.

## Peringatan jujur sebelum mulai

- Render gratis **tidur setelah 15 menit** tidak ada yang mengakses,
  dan bangunnya sekitar **semenit**. Neon gratis juga tidur saat
  nganggur. Jadi login/sync pertama setelah lama tidak dipakai bisa
  terasa lambat (bisa semenit lebih), berikutnya normal. Aplikasi
  kasir tetap bisa dipakai offline seperti biasa; perubahan terkirim
  begitu server bangun.
- Ini cocok untuk mencoba dan jualan skala kecil. Kalau nanti login
  pertama yang lambat itu mengganggu, barulah pertimbangkan hosting
  berbayar atau VPS.
- Jangan pernah mengirim connection string database, `JWT_SECRET`,
  password, atau API key SMTP ke chat atau ke repo GitHub. Isi hanya
  di dashboard Render dan simpan salinannya di tempat aman milik
  sendiri (misalnya password manager).

## Langkah 1: buat database di Neon

1. Buka [neon.tech](https://neon.tech), daftar (bisa pakai akun
   Google/GitHub), tidak perlu kartu.
2. Buat project baru, beri nama misalnya `kasir-esteh`. Pilih region
   terdekat yang tersedia (Singapore / Asia Pacific bila ada).
3. Setelah project jadi, klik tombol **Connect** di dashboard Neon.
   Di situ ada dua connection string untuk database yang sama:
   - **Pooled connection** — host-nya berakhiran `-pooler`. Ini untuk
     aplikasi yang berjalan.
   - **Direct connection** — host tanpa `-pooler`. Ini khusus untuk
     migrasi database.
   Di dialog Connect ada pilihan/toggle *Connection pooling* untuk
   berganti tampilan keduanya; salin dua-duanya dan simpan sementara
   di tempat aman. Keduanya harus mengandung `sslmode=require`
   (biasanya sudah termasuk dari Neon).
4. Jangan tutup dulu tab Neon-nya, connection string ini dipakai di
   langkah 3.

## Langkah 2: unggah source ke GitHub

Render mengambil kode dari repo Git. Proyek ini perlu ada di GitHub
milik sendiri:

1. Buat akun [github.com](https://github.com) bila belum punya.
2. Buat repository baru, misalnya `kasir-esteh`. Boleh **Private**,
   Render tetap bisa mengaksesnya setelah diizinkan.
3. Unggah isi folder proyek ini (hasil ekstrak
   `kasir-esteh-source.zip`) ke repo itu. Cara paling gampang di
   Windows: install GitHub Desktop, clone repo kosongnya, salin semua
   file proyek ke folder clone, lalu Commit dan Push.
4. Pastikan file `render.yaml` ada di **root** repo (sejajar folder
   `backend/`), karena Blueprint Render membacanya dari sana.
5. File `.env` **tidak boleh ikut terunggah** — isinya rahasia.
   File `.gitignore` di proyek sudah mengecualikan `.env`, dan zip
   source memang tidak memuat `.env`. Yang ikut hanya contohnya,
   `backend/.env.example`, dan itu aman karena isinya contoh.

## Langkah 3: deploy di Render

1. Buka [render.com](https://render.com), daftar (bisa pakai akun
   GitHub yang sama), tidak perlu kartu untuk paket gratis.
2. Di dashboard Render klik **New** → **Blueprint**.
3. Hubungkan akun GitHub bila diminta, lalu pilih repo `kasir-esteh`.
   Render membaca `render.yaml` dan menampilkan satu web service
   bernama `kasir-esteh-api` (Docker, region Singapore, plan Free).
4. Render meminta mengisi environment variable yang ditandai
   `sync: false`. Isi satu per satu:
   - `DATABASE_URL` — connection string **pooled** dari Neon
     (host berakhiran `-pooler`).
   - `DIRECT_URL` — connection string **direct** dari Neon
     (host tanpa `-pooler`). Ini dipakai migrasi Prisma saat server
     start; migrasi lewat koneksi pooled bisa menggantung, makanya
     dipisah.
   - `JWT_SECRET` — teks acak minimal 32 karakter. Buat sendiri,
     jangan memakai kata yang gampang ditebak. Di komputer yang ada
     Git Bash/terminal: `openssl rand -base64 48`. Tanpa terminal,
     pakai generator password di password manager, panjang 48
     karakter. Simpan salinannya; mengganti nilai ini nanti akan
     mengeluarkan semua sesi login.
   - `APP_ORIGIN` — alamat web kasir yang diizinkan mengakses API
     dari browser, yaitu domain Vercel aplikasi kasir, contoh
     `https://kasir-esteh.vercel.app`. Boleh beberapa alamat dipisah
     koma, misalnya domain Vercel plus `http://localhost:5173` untuk
     pengembangan. APK tidak perlu didaftarkan di sini (APK memakai
     jalur token sendiri). Kalau alamat webnya berubah, ubah nilai
     ini di Render lalu deploy ulang, kalau tidak browser akan
     menolak login dari alamat baru.
   - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` — opsional,
     hanya untuk email lupa password pemilik. Boleh dikosongkan dulu;
     lihat bagian reset password di bawah. Contoh isian ada di
     `backend/.env.example` (Resend/Brevo/Gmail App Password).
   Variabel lain (`NODE_ENV`, `COOKIE_SAMESITE=none`,
   `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `SMTP_PORT`) sudah diisi
   dari `render.yaml`, tidak perlu diubah. `COOKIE_SAMESITE=none`
   diperlukan karena frontend dan API beda domain di Render, supaya
   cookie sesi tetap terkirim.
5. Klik **Apply** / **Create** dan tunggu deploy pertama selesai.
   Render membangun image Docker, menjalankan migrasi Prisma ke Neon,
   lalu menyalakan server. Proses pertama bisa beberapa menit.
   Kalau gagal, buka tab **Logs** di service itu dan baca baris error
   terakhirnya; penyebab tersering adalah connection string tertukar
   (pooled/direct) atau `JWT_SECRET` kurang dari 32 karakter.

## Langkah 4: cek backend hidup

Buka di browser (ganti namanya bila beda):

```
https://kasir-esteh-api.onrender.com/health
https://kasir-esteh-api.onrender.com/auth/setup-status
```

- `/health` harus membalas `{"status":"ok"}`.
- `/auth/setup-status` sebelum ada toko harus membalas
  `{"needsSetup":true}`.

Buka pertama kali setelah lama nganggur bisa menunggu sekitar
semenit karena Render dan Neon bangun dulu; itu normal di paket
gratis. Refresh sekali bila halaman pertama kali gagal dimuat.

## Langkah 5: sambungkan aplikasi web & APK

1. Buka aplikasi kasir di web (alamat Vercel) atau APK. Buka
   **Pengaturan > Akun & sync**.
2. Isi **Alamat server** dengan alamat Render backend, contoh
   `https://kasir-esteh-api.onrender.com`, lalu simpan/cek koneksi.
   Pertama kali bisa menunggu sekitar semenit karena Render bangun.
3. Pilih **Buat akun pemilik pertama**, isi nama toko, nama pemilik,
   email, dan password. Ini hanya bisa sekali; setelah toko
   terdaftar, pilihan itu hilang dan tinggal **Masuk**.
4. Data yang sudah ada di device itu (produk, stok, kode diskon,
   riwayat order lama, QRIS) diunggah sebagai data awal toko. Tunggu
   status sync jadi **Tersinkron**.
5. Di device lain (web di HP/PC lain atau APK), ulangi langkah 1–2,
   lalu **Masuk** dengan email dan password pemilik yang sama. Data
   toko ditarik ke device itu. Menu contoh bawaan yang namanya sama
   tidak digandakan.
6. Akun kasir dibuat pemilik untuk pegawai: kasir bisa jualan dan
   ordernya tersinkron, tapi tidak bisa mengubah produk, stok,
   pengaturan, dan tidak melihat Uang masuk.

Memilih **Pakai tanpa akun** tetap bisa kapan pun; datanya hanya di
device itu dan tidak tersinkron. Keluar akun tidak menghapus data di
device, hanya berhenti sync.

## Langkah 6: verifikasi sync dua device

1. Di device pertama, buat satu order tunai sampai lunas. Tunggu
   status **Tersinkron** (atau ketuk **Sync sekarang** di
   Pengaturan > Akun & sync).
2. Di device kedua, buka aplikasi (atau ketuk Sync sekarang), lalu
   buka **Riwayat**. Order tadi harus muncul dengan nomor, item, dan
   total yang sama.
3. Balik arahnya: ubah harga satu produk atau tambah stok di device
   kedua, sync, lalu cek di device pertama harga/stoknya ikut berubah.
4. Tes offline: matikan internet device pertama, buat order, nyalakan
   internet lagi. Status berubah Menunggu lalu Tersinkron, dan order
   muncul di device kedua tanpa dobel.

Kalau sync gagal, pesan di **Pengaturan > Akun & sync** menyebut
penyebabnya. Yang tersering: alamat server salah ketik, `APP_ORIGIN`
di Render belum berisi domain Vercel yang dipakai, atau Render masih
bangun (tunggu semenit lalu Sync sekarang).

## Update aplikasi sesudah deploy

- **Web (Vercel)**: unggah file proyek yang berubah ke repo GitHub
  (**Add file > Upload files**; file lama bernama sama tertimpa),
  klik **Commit changes**. Vercel deploy ulang sendiri, alamat web
  langsung versi baru, data di browser tidak hilang. Zip GitHub dari
  pengembang isinya di bawah 100 file, jadi bisa sekali seret semua
  isinya.
- **Backend (Render)**: repo yang sama; Render deploy ulang sendiri
  saat repo berubah (migrasi database jalan otomatis saat start).
  Selama backend deploy ulang, kasir tetap bisa jualan offline dan
  sync menyusul.
- **APK**: pasang APK baru menimpa yang lama, data di HP tetap aman,
  login dan alamat server tidak perlu diisi ulang.

## Reset password pemilik tanpa SMTP

Tanpa SMTP, email "lupa password" tidak terkirim (aplikasi tetap
menampilkan pesan generik yang sama). Batasnya apa adanya:

- Shell di Render tidak selalu tersedia di paket gratis, jadi jangan
  mengandalkan menjalankan perintah di dalam service Render.
- Jalan yang pasti bisa: jalankan skrip reset dari komputer sendiri
  yang terhubung langsung ke database Neon. Di folder `backend/`
  hasil ekstrak source, dengan Node.js terpasang:

  ```bash
  npm install
  npm run build
  DATABASE_URL="<connection string direct Neon>" DIRECT_URL="<connection string direct Neon>" JWT_SECRET="<JWT_SECRET yang sama dengan di Render>" APP_ORIGIN="https://kasir-esteh-api.onrender.com" npm run reset-owner-password -- email@pemilik.com
  ```

  Skrip akan meminta password baru dan mencabut sesi lama pemilik.
  Connection string dan `JWT_SECRET` di perintah itu rahasia: jangan
  ditempel ke chat, jangan disimpan di file yang terunggah ke GitHub.
- Kasir yang lupa password tidak perlu email: pemilik meresetnya dari
  menu Kelola kasir di aplikasi setelah login aktif.

Kalau mau email reset beneran terkirim, isi variabel SMTP di Render
(Resend/Brevo ada paket gratis untuk volume kecil) lalu deploy ulang.

## Backup

Database akun ada di Neon; Neon gratis punya riwayat pemulihan
terbatas, bukan backup penuh. Untuk jaga-jaga, sesekali ekspor
database dari komputer sendiri memakai connection string **direct**:

```bash
pg_dump "<connection string direct Neon>" > backup-kasir.sql
```

Simpan file hasilnya di luar repo GitHub. Backup ini berisi akun,
sesi, dan data sync toko (produk, stok, order) yang ada di server.
Backup JSON dari menu Pengaturan > Backup data di aplikasi tetap
berguna sebagai salinan lokal.
