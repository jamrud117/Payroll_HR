# PeopleHub

Portal karyawan berbasis web: absensi, cuti dan izin, lembur, penggajian, dan data karyawan. Tampilannya HTML, CSS, dan JavaScript tanpa proses build, datanya di Supabase.

**Mulai dari [docs/PANDUAN-SETUP.md](docs/PANDUAN-SETUP.md).** Cara memakai tiap menu ada di dalam aplikasi, di menu Panduan.

## Yang Tersedia

- **Karyawan:** absen masuk dan pulang, pengajuan cuti, izin, sakit, setengah hari, dinas, training, dan cuti khusus, lembur, koreksi absen, slip gaji, profil.
- **Atasan:** persetujuan dan kehadiran departemennya.
- **HR:** data karyawan dan impor Excel, catat kehadiran dan Alfa, lembur, penggajian (BPJS, PPh 21, THR), laporan Excel, jam kerja per hari dan jadwal puasa, hari libur, jenis cuti, riwayat perubahan, cadangan data.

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
    core/                Sambungan, sesi, navigasi, realtime, format tanggal dan angka
    domain/              Hitungan murni: jam kerja, lembur, gaji, pajak
    services/            Baca dan simpan data, ekspor dan impor Excel
    ui/                  Komponen: form, dialog, tabel, garis hari, slip
    pages/               Satu file per halaman, pengaturan di pages/settings/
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
- Hitungan gaji ada di `domain/` tanpa akses database, jadi setiap perubahan rumus bisa langsung dites.
- Menambah halaman: buat file di `pages/`, lalu daftarkan di `routes.js`. Fitur berubah berarti `pages/manual.js` ikut diperbarui.
- `npm test` gagal bila ada fungsi, impor, atau ikon yang tidak dipakai lagi.
