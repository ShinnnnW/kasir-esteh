# Kasir Es Teh

Aplikasi kasir (POS) untuk usaha es teh UMKM. Jalan offline di tablet/HP,
langsung terbuka ke Home tanpa login dan tanpa server. Data kasir
(produk, stok, order, QRIS) tersimpan di browser/perangkat itu
sendiri (IndexedDB), jadi tiap perangkat datanya sendiri-sendiri dan
tidak tersinkron antar HP. Spesifikasi lengkap ada di `SPEC.md`, gambar
referensi di `docs/referensi.jpg`.

Menu yang tersedia: Home buat jualan, Riwayat (tab Uang masuk dan
Order, ekspor CSV), dan Pengaturan berisi Payment, Adj stock, Kategori,
Data keuangan (tarik ke Excel), Toko, dan Backup data. Adj stock ada di
dalam Pengaturan, bukan tab utama, karena mengubah stok riskan kalau
terlalu gampang diakses (permintaan pemilik 2026-12-16). Di Adj stock,
stok produk bisa ditambah dan dikurangi dengan pratinjau stok akhir,
pengurangan tidak boleh membuat stok minus, dan di tempat yang sama
produk bisa dibuat, diedit, dihapus, dan diganti fotonya.

Warna dominan aplikasi biru cyan (`#0A7C9C`, latar `#E6F4F8`), diganti dari hijau teh atas permintaan pemilik pada 2026-12-16. Token warna ada di `tailwind.config.js` dan `src/index.css`.

Home secara default urut **Paling laku**: produk dengan qty terjual terbanyak dari order lunas tampil paling atas (termasuk saat filter kategori/pencarian), dan maksimal 3 teratas yang pernah terjual dapat badge **Rekomendasi** di kartunya. Belum ada penjualan, belum ada badge. Urutan nama/harga/stok tetap bisa dipilih lewat ikon filter. (Permintaan pemilik 2026-12-16.)

Tiap produk bisa punya **pilihan tambahan** yang dipilih pemilik di form Buat/Edit produk (Pengaturan > Adj stock): Tidak ada, Tingkat gula (Tanpa gula/Sedikit/Normal/Ekstra), atau Tingkat pedas (Tidak pedas/Sedang/Pedas/Ekstra pedas). Produk baru kategori Es teh otomatis tingkat gula dan kategori Mie otomatis tingkat pedas, bisa diganti manual; produk lama mengikuti aturan yang sama lewat migrasi. Di panel Pesanan tingkatnya dipilih per baris item, beda tingkat jadi baris terpisah, dan tingkatnya tercatat di riwayat serta ekspor. Harga tidak berubah oleh pilihan ini.

## Menjalankan frontend

```bash
npm install
npm run dev      # pengembangan, buka alamat yang ditampilkan Vite
npm run build    # build produksi (termasuk typecheck)
npm run preview  # melihat hasil build
```

Hasil `npm run build` ada di `dist/index.html` sebagai satu file HTML
mandiri yang bisa langsung dibuka di browser HP/tablet. Manifest PWA
(`dist/manifest.webmanifest`) ikut terbit saat folder `dist` di-hosting,
supaya aplikasi bisa di-install ke home screen.

## Cara pasang QRIS usaha

Aplikasi tidak membuat QR sendiri dan tidak butuh nomor e-wallet. Yang
dibutuhkan gambar **QRIS usaha** (QRIS merchant) milik toko, misalnya
dari **DANA Bisnis** atau **GoPay Merchant**. QRIS usaha bisa dipindai
semua aplikasi pembayaran yang mendukung QRIS.

QR profil pribadi (QR terima uang di profil DANA/GoPay pribadi) bukan
QRIS dan tidak bisa dipindai aplikasi pembayaran lain, jadi jangan
pakai QR itu buat kasir.

1. Daftar QRIS usaha di penyedia pilihan (misalnya DANA Bisnis atau
   GoPay Merchant) dan tunggu sampai QRIS-nya aktif.
2. Simpan/screenshot gambar QRIS usaha dari aplikasi penyedia itu,
   crop sampai tinggal kotak QR-nya saja, jangan sampai tepinya
   kepotong. Pakai QR polos tanpa nominal; aplikasi membaca QRIS itu dan
   di layar bayar membuat QR dengan nominal total order sudah terisi
   otomatis, jadi pembeli tinggal memindai tanpa mengetik harga.
3. Di aplikasi kasir, buka **Pengaturan > Payment > Unggah QRIS** dan
   pilih gambar tadi. Keterangan di bawahnya menunjukkan statusnya:
   "QRIS dinamis siap" berarti nominal terisi otomatis, sedangkan
   "QR biasa terpasang" berarti gambar bukan QRIS terbaca dan pembeli
   mengetik nominal manual.
4. Tes dulu pakai aplikasi pembayaran lain dengan nominal kecil dan
   pastikan uangnya masuk ke saldo usaha yang benar sebelum dipakai
   jualan. PIN dan OTP jangan pernah diberikan ke siapa pun.

## Cara pakai singkat

1. Menu contoh es teh langsung bisa dicoba; semua produk contoh bisa
   diedit atau dihapus di **Pengaturan > Adj stock**. Kategori ditambah, diubah, atau dihapus di **Pengaturan > Kategori**
   (chip + Kategori di Home dihapus atas permintaan pemilik 2026-12-16).
2. Unggah QRIS usaha di **Pengaturan > Payment** sebelum menerima
   pembayaran (caranya di bagian atas).
3. Ketuk tombol **+** pada produk, atur pesanan di panel Pesanan, pilih
   metode **QRIS** atau **Tunai**, lalu **Bayar**. QRIS: pembeli memindai
   QR dan nominal total sudah terisi otomatis (bila QRIS dinamis siap);
   periksa nama toko dan nominal di aplikasi pembeli, setelah cek
   notifikasi pembayaran tekan **Sudah dibayar**. Tunai: masukkan uang
   yang diterima (ada tombol cepat Uang pas, Rp 10.000, Rp 20.000,
   Rp 50.000, Rp 100.000), kembalian dihitung otomatis, lalu tekan
   **Sudah dibayar**. Stok berkurang otomatis dan uang diterima beserta
   kembalian tercatat di detail riwayat.
4. **Riwayat** berisi tab Uang masuk (bisa ekspor CSV) dan tab Order.
   Rekap uang masuk per hari/minggu/bulan dan tarik ke Excel ada di
   **Pengaturan > Data keuangan**.
5. Data hanya ada di perangkat ini. Ekspor backup JSON berkala di
   **Pengaturan > Backup data**, dan impor lagi kalau ganti perangkat.
   Mengganti file HTML/APK dengan versi baru tidak menghapus data yang
   sudah tersimpan di perangkat.

## Login dan backend: di-skip dulu, disimpan untuk nanti

Fitur login (akun Pemilik/Kasir) sedang **tidak dipakai**. Aplikasi
yang sekarang tidak terhubung ke server mana pun dan tidak ada layar
masuk. Backend auth buatan sendiri yang sudah dibuat tetap disimpan di
folder `backend/` beserta spesifikasinya di `SPEC-LOGIN.md`,
`docker-compose.yml`, dan `Caddyfile`, supaya bisa diaktifkan lagi
nanti tanpa membuat ulang. Folder `backend/` tidak ikut ter-build ke
aplikasi kasir dan tidak perlu dijalankan untuk memakai aplikasi ini.

Paket deploy gratis **Render + Neon** sudah disiapkan: `render.yaml`
(Blueprint satu web service Docker gratis region Singapore, database
Neon lewat `DATABASE_URL` pooled + `DIRECT_URL` direct untuk migrasi)
dan panduan langkah demi langkah di `DEPLOY-RENDER-NEON.md`. Itu hanya
menyiapkan backend-nya hidup; login di aplikasi tetap tidak aktif
sampai integrasi auth disambungkan lagi.

Kalau nanti login mau diaktifkan lagi lewat VPS/domain sendiri, next
step-nya (sekali saja, urut dari nol):

1. Pilih hosting (VPS kecil 1 vCPU / 1 GB cukup, atau Railway/Render
   yang bisa Docker Compose) dan satu domain, misalnya
   `kasir.tokoku.com` untuk aplikasi dan API sekaligus. Arahkan DNS
   subdomain itu (record A) ke IP server. Biaya umumnya: domain
   berbayar per tahun, VPS berbayar per bulan, Railway/Render ada paket
   gratis terbatas.
2. Putuskan email reset password: SMTP Resend, Brevo, atau Gmail
   (App Password), atau lewati dan reset lewat perintah server.
   Kasir tidak memakai email.
3. Salin proyek ke server, salin `backend/.env.example` menjadi `.env`
   di root proyek, isi `DOMAIN`, `APP_ORIGIN`, `JWT_SECRET` dari
   `openssl rand -base64 48`, `POSTGRES_PASSWORD` dari
   `openssl rand -base64 24`, dan SMTP bila dipakai. File `.env`
   rahasia, jangan di-commit atau dikirim ke chat.
4. Sambungkan lagi integrasi auth ke frontend (layar masuk, peran,
   Kelola kasir) mengikuti `SPEC-LOGIN.md`, lalu build frontend dan
   jalankan `docker compose up -d --build`. Migrasi database jalan
   otomatis; Caddy mengambil HTTPS otomatis.
5. Cek `https://kasir.tokoku.com/auth/setup-status` membalas
   `{"needsSetup":true}`, buat akun pemilik pertama di aplikasi, lalu
   tes tambah/nonaktifkan kasir.
6. Jadwalkan backup database harian (`backend/scripts/backup-db.sh`),
   salin hasilnya ke luar server, dan uji pemulihannya sekali. Backup
   server hanya berisi akun; data kasir di HP tetap backup JSON dari
   **Pengaturan > Backup data**.

## Struktur folder

```
kasir-esteh/
├── src/                  aplikasi kasir (frontend)
│   ├── components/       common, layout, order, product
│   ├── pages/            Home, Riwayat, Pengaturan, Payment, AdjStock
│   ├── assets/menu/      gambar menu yang dipakai aplikasi
│   ├── services/payment/ logika QRIS
│   └── db/ store/ utils/ data, state, dan alat bantu
├── backend/              server login (di-skip dulu)
│   ├── src/              config, jobs, lib, middleware, modules
│   ├── prisma/migrations/ riwayat perubahan database
│   └── scripts/ tests/   alat bantu dan pengujian
├── public/               ikon dan manifest PWA
├── menu-images/          gambar menu + skrip pembuatnya
├── docs/                 gambar referensi awal
└── file di root          README, SPEC, render.yaml, dan config
```

`node_modules/`, `dist/`, `.env`, dan `*.tsbuildinfo` adalah hasil
install/build atau file rahasia, bukan source. Semuanya sudah diblokir
`.gitignore`, jadi tidak ikut ter-upload ke GitHub.

## Teknologi

Frontend: React + Vite + TypeScript, Tailwind CSS, Dexie (IndexedDB),
Zustand, lucide-react. Pembayaran memakai QRIS usaha yang diunggah
pemilik: aplikasi membuat QR dinamis dengan nominal total order terisi
otomatis (QR biasa yang bukan QRIS terbaca tetap bisa dipakai dengan
nominal manual), lalu kasir mengonfirmasi manual setelah pembayaran
masuk. Logikanya ada di `src/services/payment/`. Backend tersimpan
(belum dipakai): Node 22 + Express + Prisma + PostgreSQL 16.

## Kode diskon

Diskon hanya lewat kode (permintaan user 2026-12-16, menggantikan input diskon bebas). Pemilik membuat kode di Pengaturan > Kode diskon (persen atau nominal, aktif/nonaktif). Kasir memasukkan kode lewat tombol kecil "Punya kode diskon?" di panel Pesanan; kode salah atau nonaktif ditolak dan total tidak berubah.
