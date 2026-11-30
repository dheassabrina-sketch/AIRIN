# AIRIN

Prototype marketplace geospasial kebutuhan air untuk Sungailiat, Kabupaten
Bangka. Frontend React/Vite dan backend Express adalah dua aplikasi terpisah.

## Status prototype

- Halaman customer: pencarian supplier/produk, peta skematis, katalog,
  perbandingan harga, keranjang, checkout Delivery/Pickup, dan riwayat pesanan.
- Halaman supplier: ringkasan toko, pengubahan harga/stok demo, dan pembaruan
  status pesanan.
- Halaman admin: daftar pengguna/supplier demo dan pengaktifan/nonaktifkan toko.
- Login/register, token sesi, serta pemeriksaan role API tersedia untuk alur demo.
- Data contoh berada di `backend/src/data/demoData.js`. Perubahan transaksi hanya
  berada di memori backend dan hilang saat server dimulai ulang.
- Endpoint `/api/health/db` menguji koneksi MySQL ke database `airin_db_v21`.
  Data prototype belum disimpan ke MySQL karena file SQL skema dan kredensial
  tidak tersedia pada workspace; struktur database tidak dibuat atau diubah.
- Peta bersifat ilustrasi (bukan peta jalan/GPS), dan checkout belum memproses
  pembayaran sungguhan.

## Persyaratan

- Node.js LTS dan npm
- MySQL Server (hanya diperlukan untuk menguji koneksi database)
- Skema SQL `airin_db_v21` dan kredensial database untuk persistensi nyata

Jika Node.js/npm belum tersedia di Windows, buka PowerShell dan jalankan:

```powershell
winget install --id OpenJS.NodeJS.LTS --exact
```

Setelah instalasi, tutup dan buka kembali terminal lalu periksa:

```powershell
node --version
npm --version
```

Untuk MySQL, instal MySQL Community Server melalui MySQL Installer resmi,
jalankan service MySQL, lalu siapkan database `airin_db_v21` dan impor file
`airin_db_v21.sql` yang sesuai. File SQL tidak terdapat di workspace ini;
jangan membuat skema pengganti sebelum memastikan file/database sumber.

## Menjalankan aplikasi

Di terminal pertama, jalankan backend:

```powershell
cd D:\AIRIN\backend
Copy-Item .env.example .env
npm install
npm run dev
```

Backend demo berjalan pada `http://localhost:3000`. Endpoint:

- `GET http://localhost:3000/api/health`
- `GET http://localhost:3000/api/health/db`

Di terminal kedua, jalankan frontend:

```powershell
cd D:\AIRIN\frontend
Copy-Item .env.example .env
npm install
npm run dev
```

Buka `http://localhost:5173`. Atur `DB_HOST`, `DB_USER`, `DB_PASSWORD`,
`DB_PORT`, dan `DB_NAME` di `backend\.env` untuk mengaktifkan pemeriksaan
koneksi MySQL. Atur juga `JWT_SECRET` sebelum memakai backend di luar demo lokal.

## Akun demo

Semua akun memakai kata sandi `airin123`:

| Peran | Email |
|---|---|
| Customer | `customer@airin.demo` |
| Supplier | `supplier@airin.demo` |
| Admin | `admin@airin.demo` |

Akun yang didaftarkan dan transaksi demo disimpan sementara di memori.
