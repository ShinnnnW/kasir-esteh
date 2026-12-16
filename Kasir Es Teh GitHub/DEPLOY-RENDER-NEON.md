# Deploy backend login ke Render + Neon (gratis, tanpa kartu)

Panduan ini hanya untuk **backend login** di folder `backend/`. Aplikasi
kasir yang sekarang dipakai (APK/HTML) tidak berubah dan tetap jalan
tanpa login sampai login memang mau diaktifkan lagi. Backend ini yang
nanti mengurus akun Pemilik/Kasir dan sesi login; data jualan tetap di
HP kasir.

Kenapa Render + Neon:

- **Render gratis**: menjalankan backend (Docker) tanpa kartu kredit.
- **Neon gratis**: database PostgreSQL yang tidak kedaluwarsa.
  Database gratisnya Render sengaja **tidak** dipakai karena
  kedaluwarsa 30 hari lalu dihapus.

## Peringatan jujur sebelum mulai

- Render gratis **tidur setelah 15 menit** tidak ada yang mengakses,
  dan bangunnya sekitar **semenit**. Neon gratis juga tidur saat
  nganggur. Jadi login pertama setelah lama tidak dipakai bisa terasa
  lambat (bisa semenit lebih), login berikutnya normal. Setelah login,
  aplikasi kasir tetap bisa dipakai offline seperti biasa.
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
   - `APP_ORIGIN` — alamat frontend web resmi, satu-satunya yang
     diizinkan mengakses API dari browser. Untuk tes awal, isi alamat
     Render service ini sendiri, contoh
     `https://kasir-esteh-api.onrender.com` (nama persisnya terlihat
     setelah service dibuat; bila namanya beda, sesuaikan lalu deploy
     ulang). Nanti bila frontend web sudah di-hosting di domain
     sendiri, ganti ke domain itu.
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

## Langkah 5: sambungkan aplikasi

Backend hidup bukan berarti aplikasi kasir langsung memakai login.
Aplikasi yang sekarang dipakai memang sengaja tanpa login. Mengaktifkan
login lagi adalah langkah terpisah: frontend perlu dibangun ulang
dengan alamat API Render ini dan layar login disambungkan kembali,
lalu akun pemilik pertama dibuat dari layar "Buat akun pemilik"
(hanya bisa sekali; setelah toko terdaftar, `setup-status` membalas
`{"needsSetup":false}`).

Jadi urutan amannya: deploy backend ini dulu, buktikan `/health` dan
`/auth/setup-status` benar, baru putuskan kapan login diaktifkan di
aplikasi. Selama belum diaktifkan, jualan jalan seperti sekarang.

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

Simpan file hasilnya di luar repo GitHub. Backup ini hanya berisi
akun dan sesi; data kasir di HP tetap dibackup lewat menu
Pengaturan > Backup data di aplikasi.
