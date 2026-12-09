# AIRIN

Aplikasi web marketplace kebutuhan air untuk Sungailiat, Kabupaten Bangka. Frontend React/Vite dan backend Express berjalan sebagai dua aplikasi terpisah yang terhubung langsung ke database MySQL (`airin_db_v21`).

## Status aplikasi

- **Halaman customer:** pencarian supplier/produk, filter kategori usaha, peta area Sungailiat, katalog produk, perbandingan harga, keranjang belanja, checkout **Delivery/Pickup** dengan pilihan pembayaran (**COD**, **Bank Transfer**, **E-Wallet**), serta riwayat pesanan dan status pembayaran.
- **Halaman supplier:** ringkasan toko, form **Tambah produk baru** (`water_products` & `product_variants`), penyesuaian harga & stok, serta pembaruan status pesanan.
- **Halaman admin:** daftar pengguna, pengelolaan status aktif/nonaktif supplier, dan pemantauan seluruh transaksi.
- **Autentikasi & database:** registrasi akun **Customer** maupun **Mitra Supplier** (otomatis membuat entri toko di `water_suppliers`), login dengan token sesi, pemeriksaan role API, serta penyimpanan data persisten di database MySQL `airin_db_v21`.
- **Catatan:** peta pada halaman eksplorasi masih bersifat ilustrasi/skematis.

## Struktur tabel database (`airin_db_v21`)

- **`users`:** data akun pengguna (`customer`, `supplier`, `admin`), kredensial, dan informasi kontak.
- **`user_addresses`:** alamat pengiriman pengguna saat checkout metode *Delivery*.
- **`water_suppliers`:** profil toko/depot/penyedia air, kategori usaha (`supplier_type`), status layanan *Delivery/Pickup*, dan status aktif menerima pesanan.
- **`water_products`:** data induk produk air per supplier dan kategori air (`water_category`).
- **`product_variants`:** varian produk, volume/satuan jual, harga, stok, dan ketersediaan.
- **`carts` & `cart_details`:** tabel keranjang belanja pada skema database.
- **`delivery_zones` & `delivery_pricing_rules`:** tabel zona dan aturan tarif pengantaran pada skema database.
- **`orders`:** data utama pesanan, metode pemenuhan, rincian biaya, dan status pesanan.
- **`order_details`:** snapshot rincian item produk, jumlah, dan harga pada setiap pesanan.
- **`order_status_history`:** log riwayat setiap perubahan status pesanan.
- **`payments`:** pencatatan metode pembayaran (`COD`, `Bank Transfer`, `E-Wallet`), nominal, referensi, dan status pembayaran.
- **`reviews`:** tabel ulasan/rating pada skema database.

## Persyaratan

- Node.js LTS dan npm
- MySQL Server (melalui XAMPP atau MySQL Community Server) dengan database `airin_db_v21`

Jika Node.js/npm belum tersedia di Windows, buka PowerShell dan jalankan:

```powershell
winget install --id OpenJS.NodeJS.LTS --exact