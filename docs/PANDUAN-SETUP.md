# Panduan Setup PeopleHub

Ikuti urutannya dari atas. Bagian setelah Langkah 5 hanya dibaca saat dibutuhkan.

1. [Database Supabase](#langkah-1-database-supabase)
2. [Terbitkan Di GitHub Pages](#langkah-2-terbitkan-di-github-pages)
3. [Buat Akun HR Pertama](#langkah-3-buat-akun-hr-pertama)
4. [Isi Pengaturan Dan Karyawan](#langkah-4-isi-pengaturan-dan-karyawan)
5. [Uji Sebelum Dipakai](#langkah-5-uji-sebelum-dipakai)

## Langkah 1: Database Supabase

`assets/js/config.js` di paket ini sudah menunjuk ke project Supabase **PeopleHub**, jadi biasanya langkah ini tidak perlu diulang.

Jalankan `supabase/setup.sql` bila layar aplikasi memberi tanda silang pada **Versi Database Sesuai**, bila kode setup hilang, atau bila memasang di project lain:

1. Buka project PeopleHub di [supabase.com/dashboard](https://supabase.com/dashboard), lalu pilih **SQL Editor**.
2. Tempel seluruh isi `supabase/setup.sql`, lalu klik **Run**.
3. Bila muncul kotak "Potential issue detected", klik **Run query**. File ini memperbarui aturan akses miliknya sendiri, dan membuang dua kolom pengaturan versi 1.1 bila masih ada. Data karyawan, absensi, cuti, dan gaji tidak tersentuh.
4. Catat **KODE SETUP** yang tampil di hasilnya. Kode ini dipakai sekali, untuk akun HR pertama.

File itu aman dijalankan berulang kali. Data yang sudah ada tetap utuh.

## Langkah 2: Terbitkan Di GitHub Pages

Di paket gratis, GitHub Pages hanya bekerja untuk repositori **publik**. Yang terlihat umum hanya kode aplikasinya, bukan data karyawan. Baca juga [Keamanan](#keamanan) sebelum memutuskan.

### Dengan GitHub Desktop

1. Pilih **File**, **Add local repository**, lalu pilih folder `peoplehub`.
2. Klik tautan **create a repository** yang ditawarkan. Biarkan pilihan **Git ignore** pada **None**, karena folder ini sudah punya `.gitignore` sendiri. Klik **Create repository**.
3. Klik **Publish repository**, hapus centang **Keep this code private**, lalu klik **Publish repository**.

### Dengan perintah Git

Buat repositori publik kosong bernama `peoplehub` di GitHub, lalu jalankan di dalam folder `peoplehub`:

```bash
git init -b main
git add .
git commit -m "PeopleHub 1.2.0"
git remote add origin https://github.com/NAMA-AKUN/peoplehub.git
git push -u origin main
```

### Nyalakan Pages

1. Di halaman repositori, buka **Settings**, lalu **Pages**.
2. Pada **Source**, pilih **Deploy from a branch**.
3. Pada **Branch**, pilih `main` dan `/ (root)`, lalu klik **Save**.
4. Tunggu satu sampai beberapa menit. Aplikasinya terbuka di `https://NAMA-AKUN.github.io/peoplehub/`.

Alamat itulah yang dibagikan ke karyawan. Dua file ini perlu ikut ter-push:

- `.gitignore` mencegah ekspor Excel, PDF slip, cadangan, dan kunci rahasia ikut terunggah.
- `.nojekyll` membuat GitHub menyajikan file apa adanya.

## Langkah 3: Buat Akun HR Pertama

1. Buka alamat aplikasinya. Selama belum ada HR, yang tampil adalah layar **Buat Akun HR Pertama**.
2. Isi kode setup, nama, ID karyawan, email, dan password. Pakai alamat email yang benar-benar ada, karena Supabase menolak domain karangan.
3. Setelah akun ini jadi, kode setup hangus dan pendaftaran bebas tertutup. Akun lain hanya bisa dibuat dengan kode aktivasi dari HR.
4. Akun pertama ini berperan **Super Admin**: HR yang juga mengatur template persetujuan dan menentukan siapa saja yang menjadi HR.

Tambahkan minimal satu HR lagi. Kalau HR yang satu lupa password, yang lain bisa mereset aksesnya.

## Langkah 4: Isi Pengaturan Dan Karyawan

1. **Pengaturan, Perusahaan Dan Lokasi.** Nama, alamat, dan titik kantor. Pembatasan jarak absen mati sampai Anda menyalakannya.
2. **Pengaturan, Logo Dan Nama.** Pilih file logonya. Syarat ukuran dan latarnya tertulis di halaman itu dan diperiksa otomatis.
3. **Pengaturan, Struktur Organisasi.** Buat divisi, lalu departemen dan seksi di dalamnya, misalnya Production, SCF, Molded. Atasan melihat dan menyetujui pengajuan di unitnya beserta semua unit di dalamnya.
4. **Pengaturan, Jam Kerja.** Sudah terisi Senin sampai Kamis 08.00 - 17.00 dengan istirahat 12.00 - 13.00, dan Jumat 08.00 - 17.15 dengan istirahat 11.45 - 13.00. Tombol **Jadwal Puasa** membuat jam khusus untuk satu rentang tanggal.
5. **Pengaturan, Hari Libur.** Berisi libur nasional dan cuti bersama 2026 dan 2027. Untuk tiap cuti bersama, pilih **Libur**, **Libur, Potong Cuti**, atau **Tetap Masuk**. Awalnya semua **Libur**. Libur yang hanya untuk unit atau orang tertentu dibuat di bagian **Per Unit Atau Orang**: dibayar, memotong cuti masing-masing, tidak dibayar, atau tetap masuk.
6. **Pengaturan, Cuti Dan Izin.** Jatah cuti, masa kerja sebelum hak cuti mulai, dan batas pinjam cuti. Isi batasnya 0 bila perusahaan tidak mengizinkan pinjam cuti.
7. **Pengaturan, Aturan Penggajian.** Angka awalnya mengikuti peraturan pemerintah yang berlaku Januari 2027. Cocokkan upah minimum daerah Anda, tarif JKK, komponen gaji, dan kebijakan pajaknya, lalu lihat hasilnya di **Coba Hitung**.
8. **Karyawan.** Tambahkan satu per satu, atau buka **Lainnya**, **Impor Dari Excel**. Kolom Divisi, Departemen, dan Seksi membuat unit yang belum ada. Isi **Jatah Cuti Setahun** dengan jatah penuhnya, juga untuk karyawan baru: aplikasi menahannya sampai masa kerjanya cukup.
9. **Pengaturan, Template Persetujuan.** Bawaannya semua pengajuan diputuskan atasan langsung atau HR, dan Pinjam Cuti diputuskan HR. Tambahkan template bila ada unit dengan aturan lain, lalu periksa namanya di **Cek Alur**.
10. **Kode aktivasi.** Buka **Lainnya**, **Buat Kode Aktivasi**, lalu bagikan ke tiap karyawan. Kode berlaku 14 hari.

Penjelasan tiap menu ada di dalam aplikasi, di menu **Panduan**. Isinya menyesuaikan peran yang membukanya.

## Langkah 5: Uji Sebelum Dipakai

Lakukan dengan dua atau tiga orang dulu:

- [ ] Absen masuk dan pulang dari HP. Jamnya sesuai jam sebenarnya.
- [ ] Kirim pengajuan cuti, izin, dan sakit dengan lampiran, lalu setujui dari akun atasan atau HR.
- [ ] Kirim koreksi absen dan lembur, lalu setujui.
- [ ] Tulis satu informasi berisi foto dari akun karyawan, setujui dari akun HR, lalu beri komentar.
- [ ] Kirim satu kritik dari akun karyawan, balas dari akun HR, dan pastikan pengirimnya tertulis sebagai Pengirim.
- [ ] Atur libur untuk satu seksi, lalu periksa halaman Kehadiran dan Tanggal Penting di akun karyawannya.
- [ ] Hitung satu periode gaji dan **bandingkan dengan hitungan gaji yang selama ini dipakai**, komponen demi komponen.
- [ ] Buka slip dari akun karyawan setelah periode ditutup, lalu cetak. Hasilnya satu halaman A4 tanpa alamat web.
- [ ] Unduh **Pengaturan, Cadangan Data**.

Mulailah penggajian dari bulan Januari. PPh 21 Desember dihitung setahun penuh, jadi slip Januari sampai November tahun itu harus ada di aplikasi.

## Memperbarui Aplikasi

1. Ganti seluruh isi folder `peoplehub` dengan versi baru, kecuali folder `.git`. Hapus file lama yang tidak ada lagi di versi baru, dan pertahankan isi `assets/js/config.js` Anda.
2. Commit dan push. GitHub Pages memperbarui situsnya sendiri.
3. Buka aplikasinya. Bila ada tanda silang pada **Versi Database Sesuai**, jalankan `supabase/setup.sql` dari paket yang sama. Data yang ada tetap utuh.

Browser menyimpan file lama sampai sekitar 10 menit. Kalau tampilan terasa aneh sesaat setelah pembaruan, muat ulang dengan Ctrl + F5. Sebaiknya perbarui di luar jam masuk dan pulang.

### Dari 1.1.0 Ke 1.2.0

Database project **PeopleHub** sudah diperbarui, jadi cukup ganti file lalu push. Situs 1.1.0 tetap bisa dipakai sampai file barunya online. Sesudah itu:

- Susun divisi dan seksi di **Pengaturan, Struktur Organisasi**. Departemen yang sudah ada menjadi unit tingkat Departemen, dan karyawannya tetap di sana.
- Akun HR yang paling lama menjadi **Super Admin**. Ubah perannya di data karyawan bila seharusnya orang lain.
- Cocokkan **Pengaturan, Aturan Penggajian** sekali, terutama upah minimum, tarif JKK, dan kebijakan pajaknya.
- Periode gaji yang sudah ditutup tetap berisi angka lama. Supaya slipnya memakai hitungan dan tampilan baru, buka periodenya, pilih **Lainnya, Buka Kembali**, tekan **Hitung Ulang**, lalu **Tutup Periode**.
- Jalankan `supabase/setup.sql` sekali untuk membuang dua kolom pengaturan yang tidak dipakai lagi. Tunggu sampai file barunya online, karena halaman lembur, penggajian, dan laporan di 1.1.0 masih membacanya.

## Masalah Umum

| Yang tampil | Yang dilakukan |
| --- | --- |
| Halaman 404 dari GitHub | Tunggu beberapa menit, lalu periksa **Settings, Pages**. Folder yang dipilih harus `/ (root)`, dan `index.html` harus berada di tingkat teratas repositori. |
| "Aplikasi Belum Tersambung" | Ikuti tanda silang di layar itu. Penyebab tersering di paket gratis: project Supabase berhenti karena lama tidak dipakai. Buka dasbornya, lalu klik **Resume project**. |
| Tanda silang pada **Versi Database Sesuai**, atau pesan "Database belum sesuai versi aplikasi" | Jalankan `supabase/setup.sql` yang ada di paket aplikasi ini. |
| "Kodenya tidak cocok atau sudah dipakai" | Untuk karyawan, buat kode aktivasi baru. Untuk HR pertama, jalankan `select app.new_setup_code();` di SQL Editor. |
| "Alamat email ditolak" | Pakai email dengan domain yang benar-benar ada. |
| "Terlalu banyak yang masuk atau mencoba dari jaringan ini" | Supabase membatasi permintaan per alamat IP, dan satu WiFi kantor dihitung satu alamat. Tunggu beberapa menit. Untuk aktivasi serentak, bagi per unit atau naikkan batasnya di **Authentication, Rate Limits**. |
| Ikon di layar HP masih yang lama setelah logo diganti | Ikon untuk Android diambil dari `icon-192.png`, `icon-512.png`, dan `icon-maskable.png` di folder `assets/img/`. Timpa ketiganya dengan logo Anda berukuran sama, push, lalu hapus dan pasang lagi aplikasinya dari layar HP. |
| Lokasi tidak terbaca saat absen | Izinkan akses lokasi untuk alamat aplikasi di pengaturan browser, lalu nyalakan GPS. |
| Satu-satunya HR lupa password | Jalankan `select app.kode_darurat('email-hr@perusahaan.com');` di SQL Editor. Hasilnya kode aktivasi baru untuk email itu. |

## Batas Paket Gratis Supabase

- Database 500 MB per organisasi. Itu cukup untuk bertahun-tahun data absensi dan slip.
- Lampiran, foto, dan PDF 1 GB per organisasi. Foto besar diperkecil sendiri sebelum diunggah, dan menghapus tulisan di Informasi ikut menghapus filenya.
- 200 perangkat yang membuka aplikasi bersamaan mendapat pembaruan langsung. Selebihnya tetap bisa memakai aplikasi, tetapi perlu memuat ulang untuk melihat perubahan.
- Project yang sepi selama sekitar 7 hari bisa dihentikan sementara oleh Supabase.
- **Tidak ada cadangan yang bisa diunduh dari Supabase.** Unduh **Pengaturan, Cadangan Data** setiap selesai tutup gaji, lalu simpan di tempat yang aman dan bukan di repositori ini.

Untuk pemakaian resmi, pertimbangkan paket Pro supaya project tidak dihentikan dan ada cadangan harian.

## Keamanan

- **Yang boleh publik:** kode aplikasi, `setup.sql`, alamat project, dan publishable key. Data dijaga oleh aturan akses di database: karyawan hanya melihat datanya sendiri, atasan melihat kehadiran timnya, dan HR melihat semuanya.
- **Yang tidak boleh publik:** secret key (`sb_secret_...`), password database, kode setup, dan semua file yang diunduh dari aplikasi. `.gitignore` menyaring jenis file yang umum, tetapi tetap periksa daftar perubahan sebelum setiap commit.
- **Password di GitHub Pages.** GitHub menulis bahwa situs Pages [sebaiknya tidak dipakai untuk transaksi sensitif seperti mengirim password](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). Password dan data gaji aplikasi ini dikirim langsung dari browser ke Supabase, tidak melewati GitHub. Kalau ingin mengikuti anjuran itu, folder yang sama bisa dipasang di hosting statis lain, misalnya Cloudflare Pages atau Netlify, tanpa mengubah apa pun.
- **Pakai akun atau organisasi GitHub khusus.** Semua situs Pages di satu akun memakai alamat dasar yang sama (`NAMA-AKUN.github.io`), sehingga halaman lain di akun itu bisa membaca sesi masuk PeopleHub di browser yang sama. Akun khusus atau domain sendiri menutup celah ini.
- Peringatan "SECURITY DEFINER Function" di Security Advisor Supabase memang diharapkan. Aplikasi ini sengaja mengubah data hanya lewat fungsi, dan setiap fungsi memeriksa hak pemakainya sendiri.

## Memasang Di Project Supabase Lain

1. Buat project **baru** khusus PeopleHub, dengan wilayah Singapore. `setup.sql` menolak berjalan di project yang berisi aplikasi lain.
2. Jalankan `supabase/setup.sql` seperti di Langkah 1, lalu catat kode setupnya.
3. Klik **Connect** di dasbor project, lalu salin Project URL dan Publishable key ke `assets/js/config.js`.
