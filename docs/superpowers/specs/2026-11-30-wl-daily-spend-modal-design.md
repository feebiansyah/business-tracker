# Modal Spend Harian per WL

## Tujuan

Pada Overview Shopee, pengguna dapat mengeklik tanggal pada tabel Meta untuk melihat rincian Spend aktual per WL pada tanggal tersebut. Rincian dipakai untuk menelusuri pembentuk total Spend tanpa membuka halaman lain.

## Batas perubahan

- Tanggal pada tabel Meta menjadi tombol yang membuka modal.
- Modal membaca `MetaAccountDailySpend` berdasarkan akun Shopee dan tanggal yang dipilih.
- Modal menampilkan tanggal, daftar nama WL dan Spend, serta total Spend seluruh baris.
- WL terhubung yang tidak memiliki data pada tanggal tersebut tetap ditampilkan sebagai `Tidak ada data`, bukan Rp0.
- Total modal harus sama dengan nilai Spend Overview jika seluruh WL memiliki data; jika sebagian tidak tersedia, modal menampilkan peringatan data sebagian.
- Pengambilan data bersifat read-only dan hanya dilakukan saat modal dibuka.

## Tidak termasuk

- Tidak memanggil Meta Graph API.
- Tidak menjalankan Sync Meta.
- Tidak membuat atau memperbarui data database.
- Tidak mengubah scheduler, skema Prisma, rumus Overview, halaman provider lain, atau navigasi.

## Pendekatan

Pendekatan yang dipilih adalah membaca data per-WL yang sudah disimpan oleh Sync Meta. Alternatif GET langsung ke Meta ditolak karena lebih lambat, menambah pemakaian API dan rate-limit, serta dapat menghasilkan kegagalan sebagian yang tidak konsisten dengan angka Overview. Alternatif memuat seluruh rincian bersama halaman ditolak karena menambah query dan payload meskipun modal tidak dibuka.

## Perilaku dan keamanan

- Server memvalidasi ID akun Shopee, tanggal ISO, dan hubungan WL dengan akun tersebut.
- Query hanya memilih nama/status WL dan Spend untuk satu tanggal.
- Modal memiliki status loading, gagal, kosong, data sebagian, dan berhasil.
- Permintaan lama dibatalkan atau diabaikan jika pengguna menutup modal atau memilih tanggal lain.
- Tampilan ringkas dan responsif; tidak mengubah posisi atau lebar kolom tabel.

## Verifikasi

- Unit test query: seluruh WL muncul, nilai Spend benar, dan data hilang tetap `null`.
- Component test: klik tanggal membuka modal, loading/error/partial tampil benar, dan total dihitung benar.
- Regression test: sorting, pagination, nilai Overview, dan provider lain tetap bekerja.
