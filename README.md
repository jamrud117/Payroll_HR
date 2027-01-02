# PeopleHub

Portal karyawan berbasis web: absensi, cuti dan izin, lembur, penggajian, data karyawan, forum informasi, serta kritik dan saran. Tampilannya HTML, CSS, dan JavaScript tanpa proses build, datanya di Supabase.

**Mulai dari [docs/PANDUAN-SETUP.md](docs/PANDUAN-SETUP.md).** Cara memakai tiap menu ada di dalam aplikasi, di menu Panduan.

## Yang Tersedia

- **Semua:** forum Informasi untuk kabar libur, peraturan, dan acara, lengkap dengan komentar, foto, PDF, dan sematan berbatas waktu. Kritik Dan Saran tanpa nama yang dibalas HR dengan nama. Setiap pengajuan menunjukkan siapa yang memutuskan dan kapan.
- **Karyawan:** absen masuk dan pulang, pengajuan cuti, pinjam cuti, izin, sakit, setengah hari, dinas, training, dan cuti khusus, lembur, koreksi absen, slip gaji, profil.
- **Atasan:** persetujuan dan kehadiran unitnya, termasuk semua unit di dalamnya.
- **HR:** struktur organisasi (divisi, departemen, seksi), data karyawan dan impor Excel, catat kehadiran dan Alfa, lembur, penggajian (BPJS, PPh 21, THR), aturan penggajian yang bisa disesuaikan per bulan mulai berlaku, laporan Excel, jam kerja per hari dan jadwal puasa, hari libur untuk semua, per unit, atau perorangan (dibayar, potong cuti, tidak dibayar, atau tetap masuk), jenis cuti, logo dan nama aplikasi, riwayat perubahan, cadangan data.
- **Super Admin:** semua yang bisa dilakukan HR, ditambah template persetujuan dan penunjukan HR.

## Struktur

```
index.html               Satu-satunya halaman HTML
manifest.webmanifest     Supaya bisa dipasang di layar HP
assets/
  css/                   tokens, base, layout, components, pages, print
  img/  fonts/  vendor/  Logo dan ikon, huruf Archivo, supabase-js
  js/
    config.js            Alamat project dan publishable key
    main.js  routes.js   Titik mulai dan daftar halaman
    preconnect.js        Membuka sambungan ke Supabase lebih awal
    core/                Sambungan, sesi, navigasi, realtime, format tanggal dan angka
    domain/              Hitungan murni: jam kerja, unit, libur, lembur, gaji, pajak, dan aturan resmi bawaan
    services/            Baca dan simpan data, ekspor dan impor Excel
    ui/                  Komponen: form, dialog, tabel, garis hari, slip, cetakan
    pages/               Satu file per halaman, pengaturan di pages/settings/, panduan di pages/manual/
supabase/setup.sql       Seluruh database: tabel, aturan akses, fungsi, data awal
tests/                   Tes hitungan dan kerapian file
docs/PANDUAN-SETUP.md    Pemasangan, pembaruan, masalah umum, keamanan
```

## Menjalankan Di Komputer

Butuh Node.js 22 atau lebih baru.

```bash
npm start    # http://localhost:8080
npm test     # tes hitungan gaji, pajak, lembur, jadwal, dan kerapian file
```

## Aturan Kode

- Absensi, pengajuan, karyawan, dan gaji disimpan lewat fungsi database, yang memeriksa hak pemakainya. Data acuan seperti hari libur dan jenis cuti ditulis langsung dan dijaga Row Level Security.
- Jam kerja selalu dicari per tanggal (`scheduleOn`, `dayOn`), karena jadwal bisa berbeda tiap hari dan berubah saat bulan puasa.
- Hari kerja selalu ditanyakan per karyawan (`isWorkday(tanggal, karyawan)` di aplikasi, `app.calendar` di database), karena libur bisa diatur per unit atau perorangan.
- Hitungan gaji ada di `domain/` tanpa akses database, jadi setiap perubahan rumus bisa langsung dites. Angka peraturan hanya ditulis di `OFFICIAL` (`domain/rules.js`) dan disalin ke data awal `setup.sql`; `npm test` gagal bila keduanya berbeda.
- Aturan penggajian disimpan per bulan mulai berlaku (`payroll_rules`). Perubahan peraturan berarti versi baru, bukan menimpa versi lama.
- Cetakan lewat `ui/print.js`, yang mencetak lembar tersendiri dengan margin di dalam halaman supaya browser tidak menambahkan alamat web dan tanggal.
- Pengirim Kritik Dan Saran hanya tersimpan di tabel `app.feedback_senders`, yang tidak bisa dibaca lewat API. Jangan pernah mengembalikan kolom itu dari fungsi mana pun.
- Mengubah tabel atau fungsi database: naikkan `schema_version` di `setup.sql` dan `SCHEMA_VERSION` di `core/store.js` bersamaan, supaya aplikasi menolak berjalan dengan database versi lama. Kolom baru di tabel yang sudah ada butuh `alter table ... add column if not exists`, karena `create table if not exists` melewatinya.
- Ukuran memakai `rem` (1rem = 10px, membesar sendiri di monitor lebar), dan susunan halaman memakai container query di `layout.css`. Halaman baru cukup memakai `board()` dan `panel()` dari `ui/parts.js`.
- Menambah halaman: buat file di `pages/`, lalu daftarkan di `routes.js`. Fitur berubah berarti `pages/manual/` ikut diperbarui, di berkas peran yang memakainya.
- `npm test` gagal bila ada fungsi, impor, atau ikon yang tidak dipakai lagi.

## Supaya Tetap Cepat

- Halaman baca punya `tables` (boleh kosong). Data terakhirnya langsung ditampilkan saat dibuka lagi, lalu yang terbaru menyusul. Halaman berisi form tidak memakainya, supaya ketikan tidak pernah hilang.
- Fungsi database yang hanya membaca didaftarkan di `READS` (`core/api.js`). Selain itu dianggap menyimpan, dan data halaman yang tersimpan langsung dilupakan.
- `load` meminta semua datanya sekaligus dengan `Promise.all`, dan hanya untuk orang atau rentang yang ditampilkan.
- Modul yang dipakai saat aplikasi dibuka tercantum di `index.html` sebagai `modulepreload`; `npm test` gagal bila daftarnya tidak cocok.
