# Kasir Es Teh

Aplikasi kasir (POS) untuk usaha es teh UMKM. Jalan offline di tablet/HP
dan langsung terbuka ke Home. Tanpa akun, data kasir (produk, stok,
order, QRIS) tersimpan di browser/perangkat itu sendiri (IndexedDB),
jadi tiap perangkat datanya sendiri-sendiri. Sejak v3.0 (permintaan
pemilik 2026-12-17) ada **sync antar-device**: backend Express yang
sama jalan sebagai Vercel Function di `/api/*` satu project dengan
web kasir (`https://kasir-es-teh-github.vercel.app`), databasenya
Neon — jalur utama tanpa kartu, karena Render di akun pemilik tetap
minta kartu (Render tinggal alternatif). Panduannya di
`DEPLOY-RENDER-NEON.md`: buat tabel sekali di Neon SQL Editor pakai
file SQL gabungan, isi Environment Variables di Vercel, redeploy,
lalu buat akun pemilik di **Pengaturan > Akun & sync** dan login
dengan akun yang sama di web device lain dan di APK — produk, stok,
kode diskon, riwayat order, dan pengaturan toko jadi sama di semua
device. Tanpa server/akun, aplikasi tetap jalan lokal seperti
sebelumnya. Spesifikasi lengkap ada di `SPEC.md`, gambar referensi di
`docs/referensi.jpg`.

Menu yang tersedia: Home buat jualan, Riwayat (tab Uang masuk dan
Order, ekspor CSV), dan Pengaturan berisi Akun & sync, Payment,
Adj stock, Kategori, Kode diskon, Data keuangan (tarik ke Excel),
Toko, dan Backup data. Adj stock ada di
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
5. Tanpa akun, data hanya ada di perangkat ini. Dengan akun & sync
   (bagian di bawah), data sama di semua device yang login. Ekspor
   backup JSON berkala di **Pengaturan > Backup data** tetap disarankan.
   Mengganti file HTML/APK dengan versi baru tidak menghapus data yang
   sudah tersimpan di perangkat.

## Akun & sync antar-device (v3.0)

Sync bersifat opsional dan offline-first. Urutan menyalakannya:

1. Siapkan backend jalur utama Vercel + Neon (tanpa kartu; Render
   hanya alternatif karena di akun pemilik tetap minta kartu):
   jalankan file SQL gabungan sekali di Neon SQL Editor untuk membuat
   tabel, isi Environment Variables di project Vercel
   `kasir-es-teh-github` (Production), lalu redeploy dari tab
   Deployments. Backend jalan di `/api/*` satu project dengan web.
   Panduan lengkapnya `DEPLOY-RENDER-NEON.md`.
2. Di web kasir device yang datanya paling lengkap, buka
   **Pengaturan > Akun & sync**. Alamat server sudah terisi default
   origin sendiri + `/api`
   (`https://kasir-es-teh-github.vercel.app/api`), tinggal **Simpan
   alamat server**, lalu **Buat akun pemilik pertama**. Data yang
   sudah ada di device itu diunggah sebagai data awal toko.
3. Di device lain: web caranya sama lalu **Masuk**; di APK isi alamat
   server persis `https://kasir-es-teh-github.vercel.app/api`, simpan,
   lalu **Masuk** dengan akun pemilik yang sama. Data toko ditarik ke
   device itu; menu contoh yang namanya sama tidak digandakan.
4. Sesudah login, sync jalan sendiri: saat aplikasi dibuka, setelah
   order selesai, saat internet kembali, dan berkala. Statusnya
   kelihatan kecil di header dan di **Pengaturan > Akun & sync**
   (Tersinkron / Menunggu / Offline / Gagal), ada tombol
   **Sync sekarang**. Keluar akun tidak menghapus data di device,
   hanya berhenti sync.

Yang ikut tersinkron: produk (termasuk foto, kecuali foto yang terlalu
besar — aplikasi memberi tahu foto mana yang dilewati), kategori, stok,
kode diskon, order lengkap (item, tingkat gula/pedas, QRIS/Tunai, uang
diterima/kembalian, kode diskon, status lunas/batal), dan pengaturan
toko termasuk QRIS. Akun Kasir yang dibuat pemilik bisa jualan dan
ordernya tersinkron, tapi tidak bisa mengubah produk/stok/pengaturan
dan tidak melihat Uang masuk.

Cara stoknya bekerja, bahasa sederhana: stok di server tidak ditimpa
angka dari device mana pun. Stok hanya bergerak karena peristiwa:
order lunas mengurangi stok sekali saja (order yang sama terkirim
ulang tidak mengurangi dua kali), dan penyesuaian stok manual
(Adj stock, atau edit stok di form produk) terkirim sebagai
"tambah sekian / kurang sekian". Jadi dua device yang sama-sama
menyesuaikan stok saat offline tidak saling menghapus perubahan —
dua-duanya diterapkan. Riwayat order lama yang diunggah pertama kali
tidak mengurangi stok lagi, karena stok awal sudah mencerminkan
penjualan lama itu. Nomor order harian (#0001, #0002, ...) ditetapkan
server saat order pertama kali tersinkron, supaya dua device yang
jualan offline bersamaan tidak tabrakan nomor; sebelum tersinkron
nomor di device adalah perkiraan lokal.

Konflik edit produk/kategori/kode diskon/pengaturan dari dua device:
yang terakhir diubah yang menang. Order tidak pernah ditimpa.

Keamanan: password tidak disimpan di device. Di web, sesi memakai
cookie httpOnly; di APK, token sesi disimpan di penyimpanan privat
aplikasi Android. Token tidak ikut backup/ekspor. Payload QRIS hanya
tersinkron ke akun toko sendiri.

Batas paket gratis Vercel Hobby + Neon: tidak ada server tidur
(serverless bangun per request, cold start mungkin beberapa detik;
Neon juga bisa tidur saat nganggur), durasi function terbatas, dan
body request/response maksimal sekitar 4,5 MB sehingga sync dipecah
batch yang lebih kecil. Rate limit in-memory tidak konsisten
antar-instance (lapisan tambahan saja) dan cleanup token jalan
oportunistik. Kasir tetap bisa jualan offline; perubahan terkirim
begitu internet ada.

Update aplikasi web + backend: unggah file yang berubah ke repo
GitHub (**Add file > Upload files**, file lama bernama sama
tertimpa), klik **Commit changes**, Vercel deploy ulang sendiri dan
alamat web langsung versi baru (frontend dan backend `/api/*` satu
project). Data di browser tidak hilang karena update. APK di-update
dengan memasang APK baru menimpa yang lama; data di HP tetap aman.

## Struktur folder

```
kasir-esteh/
├── src/                  aplikasi kasir (frontend)
│   ├── components/       common, layout, order, product
│   ├── pages/            Home, Riwayat, Pengaturan, Payment, AdjStock
│   ├── assets/menu/      gambar menu yang dipakai aplikasi
│   ├── services/payment/ logika QRIS
│   └── db/ store/ utils/ data, state, dan alat bantu
├── api/                  entry Vercel Function (/api/*, backend yang sama)
├── backend/              server akun & sync (Vercel + Neon; Render alternatif)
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
masuk. Logikanya ada di `src/services/payment/`. Backend akun & sync:
Node 22 + Express + Prisma + PostgreSQL (Neon), deploy utama sebagai
Vercel Function `/api/*` satu project dengan frontend (tanpa kartu);
Render + Neon tinggal alternatif, lihat `DEPLOY-RENDER-NEON.md`.

## Kode diskon

Diskon hanya lewat kode (permintaan user 2026-12-16, menggantikan input diskon bebas). Pemilik membuat kode di Pengaturan > Kode diskon (persen atau nominal, aktif/nonaktif). Kasir memasukkan kode lewat tombol kecil "Punya kode diskon?" di panel Pesanan; kode salah atau nonaktif ditolak dan total tidak berubah.
