# SPEC: Aplikasi Kasir Es Teh UMKM

Dokumen ini adalah acuan lengkap untuk membangun aplikasi. Baca semua sebelum mulai coding. Kerjakan per fase, jangan loncat. **Tampilan harus mengikuti gambar referensi (bagian 3).**

---

## 1. Ringkasan

Aplikasi kasir (POS) untuk usaha es teh UMKM. Pemilik bisa mengelola stok, menjual lewat panel order, menerima pembayaran QR ke saldo DANA, dan melihat riwayat uang masuk serta riwayat order.

**Prinsip:** simpel, cepat dipakai di tablet/HP, jalan walau sinyal jelek. Tanpa akun jalan lokal per device; sejak v3.0 (2026-12-17) ada akun & sync antar-device opsional lewat backend sendiri.

## 2. Tech Stack (default)

| Bagian | Pilihan |
|---|---|
| Framework | React + Vite + TypeScript |
| Styling | Tailwind CSS |
| Penyimpanan | IndexedDB (via `dexie`) supaya data tidak hilang & bisa offline |
| State | Zustand (order aktif & UI) |
| Format | PWA (bisa di-install ke home screen) |
| Ikon | lucide-react |

Alternatif: Flutter atau React Native. Struktur fitur tetap sama.

## 3. Referensi Tampilan

Referensi: dashboard POS bergaya "Grill Restaurant" (layout 3 kolom, tema hijau-putih bersih, kartu produk dengan foto). **Tiru struktur dan gayanya, ganti isi jadi es teh.**

### 3.1 Layout 3 kolom (tablet landscape / desktop)

```
┌────┬──────────────────────────────────────┬───────────────┐
│ N  │ Header: tanggal + nama toko   [Search 🔽]│   Pesanan     │
│ A  │──────────────────────────────────────│  (panel kanan)│
│ V  │ Judul "Pilih minuman"                 │               │
│    │ [Semua][Teh][Susu][Buah][Topping]    │  item + qty   │
│ R  │──────────────────────────────────────│  ...          │
│ A  │  ┌────┐ ┌────┐ ┌────┐                │  Item/Diskon  │
│ I  │  │kartu│ │kartu│ │kartu│  grid 3 kolom│  Total        │
│ L  │  └────┘ └────┘ └────┘                │  Pembayaran   │
│    │  ┌────┐ ┌────┐ ┌────┐                │  [Bayar][Batal]│
└────┴──────────────────────────────────────┴───────────────┘
```

1. **Navigasi (rail ikon vertikal, sisi kiri, sempit ±72px)**
   Logo toko di atas, lalu ikon menu:
   1. **Home**: daftar produk
   2. **Tambah Stok**: restock & buat produk baru
   3. **Riwayat**: tab Uang Masuk dan tab Order
   4. **Pengaturan**: di bagian bawah rail (QR DANA, nama toko, backup)
   Item aktif ditandai ikon hijau + latar lembut. Tampilkan tooltip/label saat hover atau long-press.

2. **Area tengah (konten utama)**
   - Header: tanggal hari ini (kecil) di atas nama toko (tebal), **search bar** di kanan dengan ikon filter (urut paling laku/nama/harga/stok terendah; paling laku adalah default atas permintaan user 2026-12-16).
   - Judul bagian "Pilih minuman" (tanpa tautan tambahan).
   - **Chip kategori** horizontal (scroll): `Semua`, lalu kategori buatan pemilik (contoh: Teh, Susu, Buah, Topping). Chip aktif berwarna hijau solid.
   - **Grid kartu produk** (3 kolom di tablet, 2 di HP).

3. **Panel kanan "Pesanan"** (selalu tampil di tablet/desktop)
   - Judul "Pesanan" + ikon kecil untuk mengosongkan.
   - **Tipe order** (chip): `Makan di Tempat` · `Bawa Pulang` · `Antar`.
   - Daftar item: foto kecil, nama, varian/ukuran (jika ada), harga, kontrol qty `⊕ 01 ⊖`, ikon hapus.
   - Ringkasan: `Item` (subtotal), tombol kecil `Punya kode diskon?`, `Total`. Diskon hanya lewat kode yang dibuat pemilik di Pengaturan > Kode diskon (permintaan user 2026-12-16, menggantikan input diskon bebas).
   - **Pembayaran**: pilihan metode berbentuk chip. **QRIS** (default) dan **Tunai** aktif (tunai atas permintaan user 2026-12-16). `E-Wallet lain` tetap nonaktif dengan label "Segera".
   - Tombol lebar **Bayar Rp 25.000** (setara "Checkout" di referensi; angka mengikuti total) dan tombol **Batal** di bawahnya.

### 3.2 Kartu produk

Mengikuti referensi: foto di atas, di bawahnya nama (tebal) dan harga (hijau, kanan), deskripsi singkat 2 baris, lalu di bawah: info stok di kiri dan **tombol `+` Tambah** (hijau, kecil) di kanan.

**Paling laku + badge Rekomendasi (permintaan user 2026-12-16):** penjualan tiap produk dihitung dari jumlah qty pada order lunas (PAID, order batal tidak dihitung). Urutan default Home "Paling laku" menaruh penjualan terbanyak paling atas, termasuk di dalam filter kategori dan hasil pencarian; produk belum terjual urut nama supaya stabil. Maksimal 3 produk teratas yang benar-benar pernah terjual mendapat badge kecil "Rekomendasi" di kiri atas foto kartu (badge qty di kanan atas, Menipis/Habis di footer, jadi tidak bertabrakan dengan tombol `+`). Belum ada penjualan berarti tidak ada badge. Urutan dan badge diperbarui langsung setelah pembayaran selesai. Pilihan urutan lama (nama/harga/stok) tetap ada di ikon filter.

- Foto: opsional. Kalau tidak ada, pakai blok warna minuman (field `color`) dengan huruf awal nama, bukan ikon generik.
- Stok ditampilkan di tempat rating pada referensi (rating dan ikon hati **tidak dipakai**).
- Stok <= 5: badge "Menipis". Stok 0: kartu diredupkan, tombol disabled, label "Habis".

### 3.3 Gaya visual (sistem desain)

Referensi menentukan **struktur** (3 kolom, rail ikon, grid kartu, panel kanan, biru cyan-putih). Detail di bawah mengisi sisanya supaya tidak terlihat seperti template POS generik. Jangan diganti ke default framework.

**Warna** (semua nama dan hex dipakai sebagai token, jangan tambah warna lain tanpa alasan):

| Token | Hex | Dipakai untuk |
|---|---|---|
| Biru Cyan | `#0A7C9C` | Aksi utama: Tambah, Bayar, chip aktif, ikon aktif, fokus |
| Seduhan | `#B8651B` | Hanya penanda stok menipis |
| Es | `#E6F4F8` | Latar halaman |
| Kertas | `#FBFDFE` | Permukaan kartu dan panel |
| Tinta | `#17303A` | Teks (biru gelap keabu-abuan, bukan hitam murni) |
| Gula Merah | `#B23A26` | Diskon, error, hapus |

Garis pemisah dan batas kartu: `#CBE6EE`. Teks sekunder: Tinta 65%.

Catatan: warna dominan diganti dari hijau teh menjadi biru cyan atas permintaan pemilik pada 2026-12-16. Nama token di kode (`daun`, `es`, `tinta`, `garis`) dipertahankan supaya tidak ada perubahan perilaku; yang berubah hanya nilai hex-nya. Warna aksen Seduhan dan Gula Merah serta warna placeholder minuman tetap.

**Warna minuman** (dipilih pemilik saat membuat produk, dipakai sebagai latar foto placeholder): Teh pekat `#7A3E1D`, Teh susu `#C99A6B`, Melati `#8DB58A`, Markisa `#E0B23C`, Leci `#D77A7A`, Telang `#6E7FC1`.

**Tipografi**: satu keluarga saja, **Bricolage Grotesque** (variabel; fallback `system-ui`). Bobot 400 untuk teks, 600 untuk nama produk dan label, 700 untuk total. Semua angka uang memakai `font-variant-numeric: tabular-nums`. Skala: 12 / 14 / 16 / 20 / 28 / 44. Total di layar bayar memakai 44, nama toko di header 28, judul bagian 20.

**Bentuk**: radius berjenjang sesuai peran, bukan satu radius untuk semua: kartu produk 16, panel dan modal 20, tombol 12, input 10, chip dan badge bulat penuh. Kartu produk memakai garis 1px tanpa bayangan. Bayangan hanya untuk panel Pesanan (memisahkannya dari konten), drawer, dan modal. Tanpa gradien di mana pun.

**Rata teks**: konten rata kiri; angka rupiah rata kanan agar kolomnya sejajar. Panjang baris teks di bawah 70 karakter.

**Ikon**: lucide-react, stroke 1.75 di semua tempat. Jangan pakai emoji sebagai ikon.

**Satu momen utama**: layar pembayaran. QR dan total dibuat besar sampai terbaca dari seberang meja (QR sisi kiri, total 44px bobot 700 di sisi kanan). Bagian lain dibuat tenang dan seragam.

**Larangan** (ini tanda khas UI hasil generator, hindari semuanya):
- Label kecil HURUF KAPITAL di atas judul, atau label tracking lebar.
- String meta yang disambung titik tengah (`A · B · C`), atau tombol dengan panah `→`.
- Penomoran `01 / 02 / 03` pada hal yang bukan urutan.
- Animasi fade-slide-up saat halaman dimuat, atau efek hover-naik di setiap kartu.
- Satu gaya kartu yang diulang untuk semua hal, termasuk di Riwayat (pakai baris tabel, bukan kartu).
- Ikon gelas generik sebagai placeholder foto (pakai blok warna minuman + huruf awal nama).

**Gerak**: tidak ada animasi otomatis. Gerak hanya sebagai respons aksi: angka qty naik dengan efek 120ms, baris baru di panel Pesanan menyala lembut 600ms lalu memudar, toast muncul dan hilang sendiri. Hormati `prefers-reduced-motion` (matikan semuanya).

**Kualitas dasar**: kontras teks minimal WCAG AA, fokus keyboard selalu terlihat (ring 2px Daun Teh dengan jarak 2px), target sentuh minimal 44px.

### 3.4 Teks antarmuka

Bahasa Indonesia, huruf kecil biasa (sentence case), kata kerja aktif. Satu aksi punya satu nama di seluruh alur: tombol "Bayar" menghasilkan toast "Pembayaran dicatat", tombol "Batal" menghasilkan "Pesanan dibatalkan". Tanpa tanda seru, tanpa "Oops/Yay", tanpa tagline. Error tidak minta maaf; error menyebut apa yang salah dan cara memperbaikinya.

Istilah: di antarmuka panel kanan bernama **Pesanan**; di data dan kode tetap `Order`. Bagian lain di dokumen ini yang menulis "Order Saya" berarti panel Pesanan itu.

| Konteks | Teks |
|---|---|
| Menu rail | Home, Riwayat, Pengaturan (Adj stock di dalam Pengaturan, bukan tab utama; permintaan pemilik 2026-12-16) |
| Judul bagian Home | Pilih minuman |
| Tombol kartu | Tambah (label aksesibilitas: "Tambah Es Teh Manis ke pesanan") |
| Tipe order | Makan di tempat, Bawa pulang, Antar |
| Tombol utama panel | Bayar Rp 25.000 (angka mengikuti total) |
| Tombol sekunder panel | Batal |
| Konfirmasi bayar | Sudah dibayar |
| Tab Riwayat | Uang masuk, Order |
| Toast | "Es Teh Manis ditambah ke pesanan", "Pembayaran dicatat", "Pesanan dibatalkan", "Stok Es Teh Lemon bertambah 20" |
| Pesanan kosong | "Belum ada pesanan. Ketuk + pada minuman untuk mulai." |
| Home kosong | "Belum ada produk. Buat yang pertama di Pengaturan, menu Adj stock." |
| Uang masuk kosong | "Belum ada uang masuk di rentang ini." |
| Search tanpa hasil | "Tidak ada minuman bernama 'xyz'. Coba kata lain atau hapus filter kategori." |
| Stok kurang | "Stok Es Teh Lemon tinggal 2. Kurangi jumlah atau tambah stok dulu." |
| Nama kembar | "Nama sudah dipakai. Pakai nama lain, misalnya tambahkan ukuran." |
| QR belum ada | "QR DANA belum diunggah. Unggah di Pengaturan sebelum menerima pembayaran." |
| Metode belum aktif | "Segera" (tanpa penjelasan panjang) |

### 3.5 Responsif

| Lebar layar | Perilaku |
|---|---|
| Tablet/desktop (>= 1024px) | 3 kolom seperti referensi |
| Tablet portrait (640-1023px) | Rail kiri + konten; panel Order jadi drawer dari kanan dengan tombol melayang berisi jumlah item |
| HP (< 640px) | Rail pindah jadi bottom bar; Pesanan jadi bottom sheet yang dibuka dari bar "3 item, Rp 25.000" |

Di mode non-3-kolom, panel Order muncul sebagai drawer/sheet dan berisi komponen yang sama persis.

## 4. Model Data

```ts
Category {
  id: string
  name: string          // "Teh", "Susu"
}

Product {
  id: string
  name: string          // "Es Teh Manis"
  price: number         // rupiah, integer
  stock: number         // integer >= 0
  categoryId?: string
  description?: string  // maks ±60 karakter, tampil di kartu
  imageData?: string    // base64 hasil kompres, opsional
  color: string         // warna minuman (salah satu token "Warna minuman"), latar placeholder foto
  unit?: string         // "gelas", "cup"
  createdAt: number
  updatedAt: number
}

OrderItem {           // snapshot, bukan referensi
  productId: string
  name: string
  price: number
  qty: number
}

Order {
  id: string
  number: string                // nomor urut tampil, misal "#0042", reset per hari
  type: "DINE_IN" | "TAKE_AWAY" | "DELIVERY"
  items: OrderItem[]
  subtotal: number
  discount: number              // rupiah, integer
  total: number                 // subtotal - discount
  paymentMethod: "DANA_QR"
  status: "PAID" | "CANCELLED"
  createdAt: number
  paidAt?: number
  cancelledAt?: number
}

StockLog {
  id: string
  productId: string
  change: number                // + tambah, - kurang
  reason: "RESTOCK" | "SALE" | "NEW_PRODUCT" | "ADJUSTMENT_ADD" | "ADJUSTMENT_SUBTRACT"
  orderId?: string
  createdAt: number
}

Settings {
  danaQrImage: string           // base64 QR DANA pemilik
  shopName: string
  lowStockThreshold: number     // default 5
}
```

**Penting:** Order menyimpan snapshot nama dan harga, jadi riwayat tidak berubah saat harga produk diubah. **Uang Masuk tidak punya tabel sendiri**: itu hanya tampilan dari Order berstatus `PAID`.

## 5. Fitur Detail

### 5.1 Home

- Header, search, chip kategori, dan grid kartu sesuai bagian 3.
- Search memfilter real-time (nama dan deskripsi, tidak peduli huruf besar/kecil) dan bisa digabung dengan chip kategori.
- Tap `+` pada kartu: tambah 1 qty ke Order Saya (qty naik kalau sudah ada). Tidak boleh melebihi stok.
- Produk kosong: tampil "Belum ada produk" dengan tombol Buka Adj stock (ke Pengaturan > Adj stock).

### 5.2 Adj stock (di dalam Pengaturan)

Perubahan atas permintaan pemilik 2026-12-16: fitur stok yang dulu
bernama Tambah stok dan menjadi tab utama sekarang bernama **Adj
stock**, bisa menambah dan mengurangi stok, dan dipindah ke dalam
Pengaturan (sejajar Payment, Kategori, Data keuangan, Toko, Backup
data) karena mengubah stok riskan kalau terlalu gampang diakses. Tab
bar bawah dan rail tinggal Home, Riwayat, Pengaturan.

Dua tab dalam satu subview:

**A. Ubah stok produk yang sudah ada**
- Pilih produk (dropdown dengan pencarian), pilih mode Tambah atau
  Kurangi, dan isi jumlah (bilangan bulat > 0; desimal ditolak).
- Tampil pratinjau stok akhir sebelum simpan, misalnya "Stok 20
  menjadi 15".
- Pengurangan tidak boleh membuat stok minus: jumlah kurangi yang
  melebihi stok sekarang ditolak dengan pesan jelas.
- Simpan: stok diubah dan StockLog `ADJUSTMENT_ADD` atau
  `ADJUSTMENT_SUBTRACT` dicatat dalam satu transaksi atomik. Log lama
  `RESTOCK` tetap terbaca.

**B. Buat produk baru**
- Field: nama (wajib, unik tanpa memperhatikan huruf besar/kecil), harga (wajib, > 0), stok awal (>= 0), kategori (pilih atau buat baru), deskripsi singkat, foto (opsional, dikompres ke ±200px), satuan.
- Simpan: produk langsung muncul di Home, catat StockLog `NEW_PRODUCT`.
- Validasi: tolak nama kosong/duplikat, harga atau stok negatif.

Tambahan: edit produk (harga, nama, foto, kategori) dan hapus produk dengan konfirmasi. Order lama tetap aman karena memakai snapshot.

### 5.3 Panel Order Saya

- Tambah/kurangi qty lewat `⊕ ⊖`, hapus item lewat ikon tong sampah.
- **Pilihan tambahan per produk (permintaan user 2026-12-16):** pemilik memilih di form Buat/Edit produk (Pengaturan > Adj stock) antara Tidak ada, Tingkat gula (Tanpa gula/Sedikit/Normal/Ekstra, default Normal), atau Tingkat pedas (Tidak pedas/Sedang/Pedas/Ekstra pedas, default Sedang). Produk baru kategori Es teh otomatis Tingkat gula dan kategori Mie otomatis Tingkat pedas, tetap bisa diganti manual; produk lama dimigrasi dengan aturan yang sama tanpa menimpa pilihan pemilik. Di panel Pesanan, baris item produk berpilihan menampilkan chip tingkat kecil. Item sama dengan tingkat berbeda adalah baris terpisah, tingkat sama digabung, mengubah tingkat menggabungkan baris bila jadi sama, dan total qty semua baris tidak boleh melebihi stok. Tingkat tersimpan di item order (field opsional, order lama tetap terbaca), tampil di detail riwayat dan ekspor CSV/Excel sebagai label jelas (mis. "Gula: Sedikit", "Pedas: Ekstra pedas"), dan tidak mengubah harga. Keranjang lama tanpa tingkat dianggap tingkat default.
- Tipe order dipilih lewat chip (default: Makan di Tempat).
- Diskon berkode (permintaan user 2026-12-16): kasir memasukkan kode di panel Pesanan, tidak bisa mengetik nominal/persen bebas. Pemilik membuat kode (persen 1-100 atau nominal positif, aktif/nonaktif, unik tidak peka huruf besar/kecil) di Pengaturan > Kode diskon. Potongan tidak boleh melebihi subtotal, kode salah/nonaktif ditolak, dan order mencatat kode yang dipakai.
- Total dihitung otomatis: `total = subtotal - diskon`.
- **Tombol `Bayar` dan `Batal` hanya tampil selama ada item di order.** Kosong: tampil ilustrasi dan teks "Belum ada pesanan".
  - **Batal**: konfirmasi, lalu order dikosongkan. Stok tidak berubah. Catat Order `CANCELLED` ke riwayat hanya kalau sudah ada item di dalamnya.
  - **Bayar**: lanjut ke alur 5.4.
- Order aktif bertahan walau app di-refresh (simpan di localStorage).

### 5.4 Pembayaran QR DANA

**Fakta teknis:** QR DANA pribadi tidak bisa diverifikasi otomatis oleh aplikasi. Tidak ada callback saat uang masuk.

**Fase 1 (MVP): QR statis + konfirmasi manual**
1. Pemilik upload gambar QR DANA sekali di Pengaturan.
2. Tap `Bayar`: muncul layar/modal pembayaran berisi QR, total tagihan besar-besar, nomor order, dan ringkasan item.
3. Pembeli scan lalu transfer sesuai total.
4. Kasir cek notifikasi DANA di HP-nya, lalu tap **"Sudah Dibayar"**.
5. Sistem dalam satu transaksi database: buat Order `PAID`, kurangi stok tiap item, catat StockLog `SALE`, kosongkan Order Saya, tampil layar sukses (tombol "Order Baru").
6. Tombol **"Kembali"** di layar ini membatalkan proses bayar dan kembali ke order tanpa mengubah apa pun.

QR statis tidak membawa nominal, jadi tampilkan total dengan jelas supaya pembeli tidak salah ketik.

**Tunai (aktif atas permintaan user 2026-12-16):** chip Tunai di panel Pesanan membuka layar pembayaran tunai berisi total besar, kolom Uang diterima (format ribuan otomatis), tombol cepat Uang pas dan pecahan umum yang tidak di bawah total, dan kembalian yang dihitung langsung. Uang kurang menampilkan kekurangan merah dan tombol Sudah dibayar nonaktif. Konfirmasi menjalankan transaksi yang sama seperti QRIS (Order PAID metode TUNAI, stok berkurang atomik, nomor order harian), menyimpan uang diterima dan kembalian di order, dan tampil di detail riwayat serta ekspor CSV/Excel. E-Wallet lain tetap "Segera".

**Fase 2 (opsional): QRIS dinamis via payment gateway**
- Butuh akun merchant (DANA Business, Xendit, Midtrans, dsb.) dan backend kecil untuk secret key dan webhook.
- QR dibuat per order dengan nominal terkunci, status jadi `PAID` otomatis lewat webhook.
- Jangan taruh secret key di frontend.
- Abstraksikan lewat interface `PaymentProvider` supaya ganti dari manual ke gateway tidak mengubah UI lain.

### 5.5 Riwayat (dua tab)

Halaman Riwayat punya dua tab di bagian atas.

**Tab 1: Uang Masuk**
- Daftar Order berstatus `PAID`, terbaru di atas.
- Tiap baris: tanggal/jam, nomor order, ringkasan item, total.
- Ringkasan di atas daftar: **total hari ini**, **minggu ini**, **bulan ini**, plus jumlah transaksi.
- Filter rentang tanggal dan tombol ekspor CSV.

**Tab 2: Order**
- Semua order, **baik `PAID` maupun `CANCELLED`**, terbaru di atas.
- Tiap baris: nomor order, tipe (Makan di Tempat / Bawa Pulang / Antar), status (badge hijau Lunas / abu-abu Dibatalkan), jumlah item, total, waktu.
- Tap baris membuka **detail order**: daftar item lengkap (nama, qty, harga), subtotal, diskon, total, metode bayar, waktu dibuat dan dibayar.
- Filter berdasarkan status, tipe order, dan tanggal; pencarian berdasarkan nomor order atau nama produk.
- Order `PAID` tidak bisa diedit atau dihapus di versi pertama.

### 5.6 Pengaturan

- Upload/ganti QR DANA.
- Nama toko dan batas stok menipis.
- Kelola kategori (tambah, ubah nama, hapus).
- Ekspor/impor backup data (JSON), karena data hanya tersimpan di perangkat.

## 6. Aturan Bisnis

1. Stok dikurangi **hanya saat pembayaran dikonfirmasi**, bukan saat masuk order.
2. Sebelum konfirmasi bayar, cek ulang stok. Kalau ada item yang kurang, tampilkan pesan dan jangan lanjut.
3. Semua uang disimpan sebagai integer rupiah, tanpa float.
4. Order `PAID` tidak bisa diedit atau dihapus.
5. Format angka locale `id-ID`, tanpa desimal.
6. Proses bayar (buat Order + kurangi stok + log) harus atomik, dalam satu transaksi Dexie.
7. Nomor order berurutan per hari (`#0001`, `#0002`, ...) dan tidak boleh ganda.

## 7. UX

- Feedback jelas: toast saat berhasil tambah stok atau tambah ke order, getar halus saat tap `+` (opsional).
- Loading dan error state di semua aksi.
- Aksi destruktif (batal order, hapus produk, hapus kategori) selalu pakai konfirmasi.
- Gambar produk di-lazy-load dan dikompres supaya app tetap ringan.

## 8. Struktur Folder

```
src/
  components/
    layout/        // NavRail, Header, OrderPanel, BottomBar
    product/       // ProductCard, ProductGrid, CategoryChips
    order/         // OrderItemRow, OrderTypeChips, DiscountInput, PaymentMethodChips
    common/        // SearchBar, Toast, ConfirmDialog, EmptyState
  pages/           // Home, AdjStock (subview Pengaturan), History (UangMasuk, Order), OrderDetail, Payment, Settings
  db/              // schema Dexie, query helper
  store/           // zustand: activeOrder, ui
  services/
    payment/       // PaymentProvider interface, ManualDanaProvider (+ gateway nanti)
  utils/           // formatRupiah, date helper, csv export, image compress
  types.ts
```

## 9. Rencana Kerja per Fase

**Fase 0: Setup**
- Inisialisasi proyek, Tailwind (token warna hijau dan radius), Dexie, Zustand, PWA manifest.

**Fase 1: Kerangka tampilan**
- Token desain (warna, tipografi, radius, bayangan) sesuai 3.3 dibuat dulu sebagai CSS variables/Tailwind theme.
- Layout 3 kolom + NavRail + header + responsif (drawer/bottom sheet), sesuai referensi.

**Fase 2: Stok & Home**
- Schema DB, kategori, halaman Tambah Stok (produk baru + restock), Home dengan kartu produk, chip kategori, dan search.

**Fase 3: Order**
- Tombol `+`, panel Order Saya (qty, tipe order, diskon, total), tombol Bayar dan Batal sesuai kondisi.

**Fase 4: Pembayaran**
- Upload QR DANA, layar bayar, konfirmasi manual, pengurangan stok atomik, nomor order.

**Fase 5: Riwayat**
- Tab Uang Masuk (ringkasan harian/mingguan/bulanan, filter, CSV) dan tab Order (semua status, detail order, filter).

**Fase 6: Poles**
- Empty/error state, backup JSON, ikon dan splash PWA.

**Fase 7 (opsional): QRIS dinamis**
- Backend kecil + webhook + `GatewayProvider`.

## 10. Kriteria Selesai

- [ ] Tampilan sesuai referensi: rail ikon kiri, konten tengah dengan search dan chip kategori, panel Order Saya di kanan.
- [ ] Bisa membuat produk baru (dengan kategori dan foto opsional) dan muncul di Home.
- [ ] Bisa menambah stok produk yang ada.
- [ ] Tap `+` memasukkan produk ke order, tidak bisa melebihi stok.
- [ ] Tipe order bisa diatur dan diskon hanya lewat kode pemilik, total terhitung benar.
- [ ] Tombol Bayar dan Batal tampil saat order berisi, hilang saat kosong.
- [ ] Batal mengosongkan order tanpa mengubah stok dan tercatat sebagai order dibatalkan.
- [ ] Bayar menampilkan QR DANA dan total yang benar.
- [ ] Setelah "Sudah Dibayar": stok berkurang, order `PAID` tercatat, panel order kosong.
- [ ] Riwayat punya dua tab: **Uang Masuk** (hanya yang lunas, dengan total harian/mingguan/bulanan) dan **Order** (lunas dan dibatalkan, dengan detail).
- [ ] Search dan chip kategori memfilter produk real-time.
- [ ] Data bertahan setelah app ditutup, dan app jalan offline.
- [ ] Layout responsif: 3 kolom di tablet, drawer/bottom sheet di layar kecil.
- [ ] Hanya token warna dan satu keluarga font dari 3.3 yang dipakai; tidak ada gradien, label huruf kapital, panah di tombol, atau animasi otomatis.
- [ ] Semua teks antarmuka sesuai tabel 3.4 (sentence case, nama aksi konsisten, error menyebut cara memperbaiki).
- [ ] Layar pembayaran: QR dan total terbaca jelas dari jarak jauh.

## 11. Di Luar Cakupan (untuk sekarang)

Multi-cabang, printer struk, rating dan favorit produk, laporan laba rugi, pembayaran Debit/e-wallet lain (chip hanya ditampilkan nonaktif), verifikasi pembayaran otomatis (masuk Fase 7). Pembayaran Tunai sudah aktif sejak permintaan user 2026-12-16 (lihat 5.4). Login Pemilik/Kasir dan sinkronisasi antar-device (web + APK) aktif sejak v3.0 permintaan user 2026-12-17: akun opsional, mode tanpa akun tetap lokal, sync offline-first (produk/kategori/stok/kode diskon/order/pengaturan toko), stok bergerak lewat peristiwa order lunas dan penyesuaian stok (bukan timpa angka), nomor order harian ditetapkan server saat tersinkron. Hosting jalur utama: backend Express sebagai Vercel Function `/api/*` satu project dengan web kasir + database Neon (tanpa kartu; Render tetap minta kartu di akun pemilik, jadi hanya alternatif). Detail di README bagian "Akun & sync antar-device" dan DEPLOY-RENDER-NEON.md.

## 12. Hal yang Perlu Diputuskan Pemilik

1. Daftar produk awal, harga, dan kategori (misal Teh, Susu, Buah, Topping).
2. Perlu varian ukuran (S/M/L) per produk, atau cukup produk terpisah?
3. Apakah tipe order "Antar" dipakai, atau cukup Makan di Tempat dan Bawa Pulang?
4. Satu perangkat kasir saja, atau lebih dari satu? (lebih dari satu butuh backend)
5. Punya akun DANA Business/merchant? Menentukan apakah Fase 7 bisa dikerjakan.
