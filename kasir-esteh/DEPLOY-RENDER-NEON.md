# Deploy akun & sync: Vercel + Neon (jalur utama, tanpa kartu)

> Nama file ini masih `DEPLOY-RENDER-NEON.md` biar tautan dari README
> dan SPEC tidak putus, tapi isinya sudah jalur utama yang baru:
> **Vercel + Neon**. Render sekarang cuma alternatif di bagian bawah.

Panduan ini buat menyalakan **akun & sync antar-device**. Sesudah
beres, data kasir (produk, stok, kode diskon, riwayat order,
pengaturan toko/QRIS) jadi sama di web device mana pun dan di APK,
setelah login dengan akun yang sama. Aplikasi kasirnya sendiri tetap
jalan offline; tanpa langkah ini, data tiap device sendiri-sendiri
seperti sebelumnya.

Kenapa Vercel + Neon, bukan Render:

- Render di akunmu ternyata tetap minta kartu, jadi jalur itu
  ditinggalkan sebagai jalur utama.
- Frontend kasir sudah jalan di Vercel
  (`https://kasir-es-teh-github.vercel.app`, dari repo GitHub
  `ShinnnnW/kasir-esteh`). Backend Express yang sama sekarang jalan
  sebagai **Vercel Function di `/api/*`, satu project yang sama** —
  jadi tidak ada server terpisah yang perlu diurus atau dibayar.
- Database tetap **Neon** (PostgreSQL gratis, region Singapore, tidak
  kedaluwarsa). Project Neon-nya sudah kamu buat.

Gambaran akhirnya:

```
Web kasir (Vercel) ─┐
                    ├─► https://kasir-es-teh-github.vercel.app/api/* ─► Neon (Singapore)
APK kasir ──────────┘        (backend Express, serverless)
```

Urutan langkahnya: **(1)** buat tabel di Neon pakai file SQL →
**(2)** isi Environment Variables di Vercel → **(3)** redeploy →
**(4)** cek `/api/health` → **(5)** buat akun pemilik pertama dari
web → **(6)** login akun yang sama di APK → **(7)** tes sync dua
device. Totalnya santai saja, tidak ada yang perlu diburu-buru.

## Catatan keamanan sebelum mulai (penting)

- **Jangan pernah mengirim connection string Neon, password
  database, `JWT_SECRET`, atau password akun ke chat** — termasuk ke
  Rimuru. Itu cuma ditempel di dashboard Neon/Vercel dan disimpan di
  tempat aman milikmu sendiri (password manager).
- File SQL di langkah 1 tidak berisi data/rahasia apa pun, cuma
  struktur tabel. Aman dibuka dan dibaca dulu sebelum di-Run.
- Tidak ada endpoint migrasi publik. Tabel dibuat sekali olehmu
  sendiri lewat Neon SQL Editor; sesudah itu tidak ada orang luar
  yang bisa mengubah struktur database dari internet.

## Langkah 1: buat tabel di Neon (sekali saja)

1. Buka file **`kasir-esteh-neon-setup.sql`** yang dikirim bareng
   panduan ini, salin **seluruh** isinya.
2. Buka dashboard [Neon](https://neon.tech), masuk ke project
   `kasir-esteh` (Singapore) yang sudah kamu buat, lalu buka menu
   **SQL Editor**. Pastikan database/branch yang dipilih adalah yang
   masih kosong dan memang mau dipakai.
3. Tempel SQL-nya ke editor, lalu klik **Run**. Jalankan **sekali
   saja** — jangan di-Run ulang sebagai cara update. (Filenya memang
   dibuat aman kalau tidak sengaja ke-Run dua kali, tapi update skema
   berikutnya pakai file migrasi baru, bukan file ini lagi.)
4. Di akhir SQL ada SELECT daftar tabel. Hasilnya harus **13 tabel**:
   `login_attempts`, `password_reset_tokens`, `refresh_tokens`,
   `shops`, `sync_categories`, `sync_changes`,
   `sync_discount_codes`, `sync_order_counters`, `sync_orders`,
   `sync_products`, `sync_settings`, `sync_stock_adjustments`,
   `users`. Kalau 13 itu muncul, langkah ini beres. Tabelnya masih
   kosong semua — akun pemilik dibuat nanti dari aplikasi, bukan dari
   SQL.
5. Kalau Run error: berhenti, jangan hapus tabel apa pun, jangan
   Run berulang-ulang. Screenshot/catatan pesan errornya saja (tanpa
   connection string) lalu tanya dulu.

## Langkah 2: ambil connection string dari Neon

Masih di dashboard Neon, klik tombol **Connect**. Di situ ada dua
connection string untuk database yang sama (ada pilihan/toggle
*Connection pooling* untuk berganti tampilan):

- **Pooled connection** — host-nya berakhiran `-pooler`. Ini yang
  dipakai backend yang berjalan.
- **Direct connection** — host **tanpa** `-pooler`. Ini untuk
  keperluan migrasi/administrasi database.

Salin dua-duanya, simpan sementara di tempat aman. Keduanya harus
mengandung `sslmode=require` (biasanya sudah termasuk dari Neon).
Jangan ditempel ke chat.

## Langkah 3: isi Environment Variables di Vercel

1. Buka [Vercel](https://vercel.com), masuk ke project
   **`kasir-es-teh-github`**.
2. Buka **Settings > Environment Variables**.
3. Tambahkan variabel di bawah ini satu per satu, semuanya untuk
   environment **Production**. Nama variabelnya persis seperti ini
   (huruf besar semua):

   | Nama | Isi persis |
   |---|---|
   | `DATABASE_URL` | connection string Neon **pooled** (host berakhiran `-pooler`) |
   | `DIRECT_URL` | connection string Neon **direct** (host tanpa `-pooler`) |
   | `JWT_SECRET` | teks acak **minimal 48 karakter** (lihat catatan di bawah) |
   | `APP_ORIGIN` | `https://kasir-es-teh-github.vercel.app` |
   | `COOKIE_SAMESITE` | `lax` |
   | `COOKIE_SECURE` | `true` |
   | `TRUST_PROXY` | `1` |

   Catatan tiap variabel:

   - `DATABASE_URL` / `DIRECT_URL`: jangan tertukar. Yang pooled
     selalu ada `-pooler` di host-nya. `DIRECT_URL` di jalur Vercel
     ini tidak dipakai migrasi otomatis (tabel sudah kamu buat
     manual di langkah 1), tapi tetap diisi karena backend
     memerlukannya dan berguna kalau suatu saat migrasi dijalankan
     dari komputermu.
   - `JWT_SECRET`: buat pakai generator password di password
     manager, panjang 48 karakter atau lebih, acak beneran — jangan
     pakai kata/nama/tanggal yang gampang ditebak. Simpan salinannya
     di password manager. Jangan diganti-ganti: mengganti nilai ini
     akan mengeluarkan semua sesi login yang sedang aktif.
   - `APP_ORIGIN`: persis alamat web kasirnya, **tanpa** slash di
     akhir dan **tanpa** `/api`. Ini daftar alamat web yang diizinkan
     mengakses API dari browser. APK tidak perlu didaftarkan di sini.
   - `COOKIE_SAMESITE=lax`: karena web dan API sekarang satu domain
     yang sama, cookie sesi cukup `lax` (di jalur Render dulu harus
     `none` karena beda domain).
   - SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
     `MAIL_FROM`) **opsional, boleh kosong / tidak dibuat sama
     sekali**. Itu cuma untuk email lupa password pemilik. Tanpa
     SMTP aplikasi tetap jalan normal; bedanya email reset tidak
     terkirim (lihat bagian reset password di bawah).

4. Klik **Save** untuk tiap variabel. Environment Variables baru
   berlaku sesudah redeploy — itu langkah berikutnya.

## Langkah 4: redeploy di Vercel

1. Di project `kasir-es-teh-github`, buka tab **Deployments**.
2. Di deployment Production paling atas, klik menu titik tiga
   (**⋯**) lalu **Redeploy**. Kalau ditanya, pakai cache build yang
   ada saja (tidak perlu *Use existing Build Cache* dimatikan).
3. Tunggu statusnya jadi **Ready**. Sesudah ini backend `/api/*`
   sudah jalan dengan Environment Variables yang baru.

Catatan: push/update repo GitHub `ShinnnnW/kasir-esteh` juga
otomatis deploy ulang seperti sebelumnya, dan itu sekaligus
memperbarui frontend dan backend karena satu project.

## Langkah 5: cek backend hidup

Buka dua alamat ini di browser:

```
https://kasir-es-teh-github.vercel.app/api/health
https://kasir-es-teh-github.vercel.app/api/auth/setup-status
```

- `/api/health` harus membalas `{"status":"ok"}`. Artinya backend
  jalan **dan** berhasil menyambung ke Neon.
- `/api/auth/setup-status` sebelum ada akun pemilik harus membalas
  `{"needsSetup":true}`.

Kalau yang muncul error 500 / "Database belum siap": hampir selalu
penyebabnya Environment Variables belum ke-redeploy, connection
string pooled/direct tertukar, atau tabel di langkah 1 belum
terbentuk. Cek tiga itu dulu. Log errornya bisa dilihat di Vercel:
project `kasir-es-teh-github` > **Logs** (atau tab **Functions**),
cari request `/api/health` yang gagal.

## Langkah 6: buat akun pemilik pertama dari web

Lakukan ini di **device yang datanya paling lengkap** (produk, stok,
riwayat, QRIS yang mau dijadikan data awal toko), karena data di
device inilah yang diunggah pertama kali.

1. Buka `https://kasir-es-teh-github.vercel.app`, lalu
   **Pengaturan > Akun & sync**.
2. Kolom **Alamat server** di web sudah terisi default alamatnya
   sendiri ditambah `/api`
   (`https://kasir-es-teh-github.vercel.app/api`). Kamu tinggal klik
   **Simpan alamat server**.
3. Pilih **Buat akun pemilik pertama**, isi nama toko, nama pemilik,
   email, dan password. Ini hanya bisa sekali; sesudah toko
   terdaftar pilihan itu hilang dan tinggal **Masuk**. Simpan
   email+password ini di password manager.
4. Data yang sudah ada di device itu (produk, stok, kode diskon,
   riwayat order lama, QRIS) diunggah sebagai data awal toko. Tunggu
   status sync jadi **Tersinkron** sebelum lanjut ke device lain.

## Langkah 7: login di APK (dan device lain)

1. Di APK, buka **Pengaturan > Akun & sync**.
2. Isi **Alamat server** persis ini, lalu simpan:

   ```
   https://kasir-es-teh-github.vercel.app/api
   ```

3. **Masuk** dengan email dan password pemilik yang sama seperti
   langkah 6. Data toko ditarik ke APK; menu contoh bawaan yang
   namanya sama tidak digandakan.
4. Web di HP/PC lain caranya sama seperti langkah 6 tapi pilih
   **Masuk**, bukan buat akun baru.
5. Akun kasir buat pegawai dibuat pemilik dari dalam aplikasi:
   kasir bisa jualan dan ordernya tersinkron, tapi tidak bisa
   mengubah produk, stok, pengaturan, dan tidak melihat Uang masuk.

Memilih **Pakai tanpa akun** tetap bisa kapan pun; datanya hanya di
device itu dan tidak tersinkron. Keluar akun tidak menghapus data di
device, hanya berhenti sync.

## Langkah 8: verifikasi sync dua device

1. Di device pertama, buat satu order tunai sampai lunas. Tunggu
   status **Tersinkron** (atau ketuk **Sync sekarang** di
   Pengaturan > Akun & sync).
2. Di device kedua, buka aplikasi (atau ketuk Sync sekarang), lalu
   buka **Riwayat**. Order tadi harus muncul dengan nomor, item, dan
   total yang sama.
3. Balik arahnya: ubah harga satu produk atau tambah stok di device
   kedua, sync, lalu cek di device pertama harga/stoknya ikut
   berubah.
4. Tes offline: matikan internet device pertama, buat order,
   nyalakan internet lagi. Status berubah Menunggu lalu Tersinkron,
   dan order muncul di device kedua tanpa dobel.

Kalau sync gagal, pesan di **Pengaturan > Akun & sync** menyebut
penyebabnya. Yang tersering: alamat server salah ketik (di APK harus
persis `https://kasir-es-teh-github.vercel.app/api`), atau
Environment Variables di Vercel belum di-redeploy sesudah diubah.

## Batas paket gratis Vercel Hobby + Neon (apa adanya)

- **Tidak ada server tidur** seperti Render. Backend serverless
  bangun per request; request pertama sesudah lama nganggur bisa
  kena *cold start* (beberapa detik, bukan semenit). Neon gratis
  juga bisa tidur saat nganggur dan bangun saat diakses, jadi
  login/sync pertama bisa terasa agak lambat, berikutnya normal.
  Kasir tetap bisa jualan offline; perubahan terkirim begitu
  koneksi ada.
- **Durasi function terbatas** di Hobby, dan **body request/response
  maksimal sekitar 4,5 MB**. Aplikasi sudah memecah sync jadi batch
  yang lebih kecil supaya aman di bawah batas itu; foto produk yang
  terlalu besar tetap bisa dilewati sync dan aplikasi memberi tahu
  foto mana yang dilewati.
- **Rate limit** (pembatas percobaan login) disimpan di memori
  tiap instance serverless, jadi tidak konsisten antar-instance —
  anggap itu lapisan tambahan saja, bukan benteng utama. Yang
  menjaga akun tetap password yang kuat dan `JWT_SECRET` yang acak.
- **Cleanup token kedaluwarsa** jalan oportunistik (numpang request
  yang masuk, paling sering sekali per jam per instance), bukan
  terjadwal rapi seperti server yang nyala terus. Dampaknya cuma
  token lama bersihnya agak telat; tidak berpengaruh ke jualan.
- Ini cocok untuk mencoba dan jualan skala kecil. Kalau nanti batas
  Hobby mulai mengganggu (traffic besar, butuh durasi function
  panjang), barulah pertimbangkan paket berbayar atau VPS.

## Update aplikasi sesudah deploy

- **Web + backend (Vercel)**: unggah file proyek yang berubah ke
  repo GitHub `ShinnnnW/kasir-esteh` (**Add file > Upload files**;
  file lama bernama sama tertimpa), klik **Commit changes**. Vercel
  deploy ulang sendiri, alamat web langsung versi baru, data di
  browser tidak hilang. Frontend dan backend satu project, jadi
  dua-duanya ikut ter-update sekaligus.
- **Skema database**: kalau suatu saat ada migrasi baru, kamu akan
  dikasih file SQL tambahan untuk di-Run sekali di Neon SQL Editor
  seperti langkah 1. Jangan Run ulang file setup awal.
- **APK**: pasang APK baru menimpa yang lama, data di HP tetap aman,
  login dan alamat server tidak perlu diisi ulang.

## Reset password pemilik tanpa SMTP

Tanpa SMTP, email "lupa password" tidak terkirim (aplikasi tetap
menampilkan pesan generik yang sama). Jalan yang pasti bisa:
jalankan skrip reset dari komputermu sendiri yang terhubung langsung
ke database Neon. Di folder `backend/` hasil ekstrak source, dengan
Node.js terpasang:

```bash
npm install
npm run build
DATABASE_URL="<connection string direct Neon>" DIRECT_URL="<connection string direct Neon>" JWT_SECRET="<JWT_SECRET yang sama dengan di Vercel>" APP_ORIGIN="https://kasir-es-teh-github.vercel.app" npm run reset-owner-password -- email@pemilik.com
```

Skrip akan meminta password baru dan mencabut sesi lama pemilik.
Connection string dan `JWT_SECRET` di perintah itu rahasia: jangan
ditempel ke chat, jangan disimpan di file yang terunggah ke GitHub.

Kasir yang lupa password tidak perlu email: pemilik meresetnya dari
menu Kelola kasir di aplikasi setelah login aktif.

Kalau mau email reset beneran terkirim, isi variabel SMTP di Vercel
(Resend/Brevo ada paket gratis untuk volume kecil) lalu redeploy.

## Backup

Database akun ada di Neon; Neon gratis punya riwayat pemulihan
terbatas, bukan backup penuh. Untuk jaga-jaga, sesekali ekspor
database dari komputermu sendiri memakai connection string
**direct**:

```bash
pg_dump "<connection string direct Neon>" > backup-kasir.sql
```

Simpan file hasilnya di luar repo GitHub. Backup ini berisi akun,
sesi, dan data sync toko (produk, stok, order) yang ada di server.
Backup JSON dari menu Pengaturan > Backup data di aplikasi tetap
berguna sebagai salinan lokal.

## Alternatif: Render + Neon (kalau suatu saat kartunya beres)

Backend yang sama juga bisa jalan sebagai server Docker terpisah di
Render; file `render.yaml` di root repo adalah Blueprint-nya. Ini
**bukan jalur utama** karena Render di akunmu minta kartu, dan ada
kekurangannya: service gratis Render **tidur setelah 15 menit**
nganggur dan bangunnya sekitar **semenit**, jadi login/sync pertama
sesudah lama bisa lambat. Tapi kalau suatu saat mau pindah, ringkasnya:

1. Tabel Neon tetap sama (langkah 1 di atas; atau biarkan migrasi
   Prisma jalan otomatis saat service Render start, seperti diatur
   di `render.yaml`).
2. Di Render: **New > Blueprint**, hubungkan repo
   `ShinnnnW/kasir-esteh`, service-nya bernama `kasir-esteh-api`
   (Docker, region Singapore). Isi `DATABASE_URL` (pooled),
   `DIRECT_URL` (direct), `JWT_SECRET` (acak ≥48 karakter, sama
   persis dengan di Vercel kalau mau sesi tidak putus),
   `APP_ORIGIN=https://kasir-es-teh-github.vercel.app`, SMTP
   opsional. Beda pentingnya: `COOKIE_SAMESITE=none` (sudah diatur
   di `render.yaml`) karena frontend dan API beda domain.
3. Cek `https://kasir-esteh-api.onrender.com/health` dan
   `/auth/setup-status` (tanpa awalan `/api` di jalur ini).
4. Alamat server di aplikasi diganti jadi
   `https://kasir-esteh-api.onrender.com` di web maupun APK.

Jangan menjalankan dua jalur sekaligus untuk toko yang sama kecuali
memang lagi masa pindahan — pilih satu alamat server yang dipakai
semua device, biar tidak bingung data masuk ke mana.
