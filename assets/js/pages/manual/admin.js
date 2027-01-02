// Panduan: HR

import { html } from '../../core/dom.js';
import { decimal, rupiah } from '../../core/format.js';
import { isSuper } from '../../core/store.js';
import { tiersText } from '../../domain/overtime.js';
import { taxPolicy } from '../../domain/rules.js';

export default {
  title: 'Sebagai HR',
  topics: [
    ['mulai', 'Mulai Memakai Aplikasi', () => html`<ol>
      <li>Periksa <b>Pengaturan</b>: nama perusahaan dan logo, struktur organisasi, jam kerja tiap hari, hari libur, dan aturan penggajian.</li>
      <li>Masukkan karyawan. Untuk banyak karyawan sekaligus, buka Karyawan, <b>Lainnya</b>, <b>Impor Dari Excel</b>, lalu isi templatnya.</li>
      <li>Buat kode aktivasi: satu per satu dari halaman karyawan, atau sekaligus lewat <b>Lainnya</b>, <b>Buat Kode Aktivasi</b>.</li>
      <li>Bagikan kode ke tiap karyawan. Mereka membuka aplikasi, memilih <b>Aktivasi Akun</b>, lalu membuat password sendiri.</li>
      <li>Sesuaikan sisa cuti yang sudah terpakai di bagian <b>Saldo Cuti</b> pada halaman tiap karyawan.</li></ol>
      <p>Sebaiknya mulai di awal bulan. Supaya PPh 21 bulan Desember bisa dihitung otomatis, slip Januari sampai November tahun itu harus ada di aplikasi.</p>`],
    ['struktur', 'Struktur Organisasi', () => html`<p>Buka <b>Pengaturan, Struktur Organisasi</b>. Divisi berisi departemen, departemen berisi seksi. Contohnya seorang staf ekspor impor di divisi Management, departemen Logistics, seksi Exim Staff.</p>
      <ol><li>Tekan <b>Tambah Divisi</b>, lalu tombol tambah di baris divisi untuk mengisi departemennya, dan di baris departemen untuk mengisi seksinya.</li><li>Masukkan orangnya lewat titik tiga, <b>Tempatkan Karyawan</b>. Bisa juga dari form karyawan atau kolom Divisi, Departemen, dan Seksi di file impor.</li><li>Nama dan letak unit bisa diubah kapan saja lewat <b>Ubah Nama Atau Letak</b>; isinya ikut pindah.</li></ol>
      <p>Struktur ini dipakai untuk menyaring daftar, mengatur libur, menentukan atasan yang menyetujui, dan merinci laporan.</p>`],
    ['karyawan', 'Data Karyawan', () => html`<p>Halaman karyawan memuat data kerja, gaji, data pribadi, saldo cuti, dokumen, dan absensi terakhir. Data gaji, NIK, rekening, dan dokumen hanya terlihat oleh HR dan karyawan itu sendiri.</p>
      <h3>Karyawan Keluar</h3><p>Ubah statusnya menjadi <b>Nonaktif</b> dan isi tanggal keluarnya. Ia tidak bisa masuk lagi, riwayatnya tetap tersimpan, dan gaji terakhirnya dihitung prorata.</p>
      <h3>Gaji</h3><p>Yang diisi di data karyawan adalah nilai acuannya. Uang makan misalnya diisi per hari, lalu dikalikan hari masuk saat gaji dihitung. Isiannya mengikuti komponen di Aturan Penggajian.</p>
      <h3>Peran</h3><p><b>Atasan</b> melihat kehadiran dan menyetujui pengajuan di unitnya, termasuk unit di dalamnya. <b>HR</b> melihat dan mengubah semuanya, termasuk gaji. Mengangkat HR baru dan mengubah template persetujuan hanya bisa dilakukan <b>Super Admin</b>.</p>`],
    ['jadwal', 'Mengatur Jam Kerja Dan Jadwal Puasa', () => html`<p>Buka <b>Pengaturan, Jam Kerja</b>. Setiap hari punya jam masuk, istirahat, dan pulang sendiri. Telat, pulang cepat, setengah hari, dan lembur dihitung dari jadwal pada tanggalnya.</p>
      <h3>Bulan Puasa</h3><ol><li>Tekan <b>Jadwal Puasa</b>. Tanggalnya sudah diperkirakan dari Idul Fitri di Hari Libur; sesuaikan setelah penetapan pemerintah.</li><li>Ubah jam masuk, istirahat, dan pulang tiap hari, termasuk Jumat, lalu simpan.</li><li>Jadwal berlaku sendiri mulai tanggal awalnya dan kembali ke jadwal biasa sesudah tanggal akhirnya.</li></ol>
      <h3>Mengubah Jadwal Biasa</h3><p>Tekan <b>Ubah Jadwal</b> dan pilih tanggal mulai berlakunya. Absensi sebelum tanggal itu tetap memakai jam yang lama.</p>`],
    ['libur', 'Hari Libur Dan Cuti Bersama', () => html`<p>Buka <b>Pengaturan, Hari Libur</b>. Yang diisi di sini berlaku untuk semua karyawan. Untuk setiap cuti bersama, pilih salah satu:</p>
      <ul><li><b>Libur</b>: bukan hari kerja, saldo cuti tidak berkurang.</li><li><b>Libur, Potong Cuti</b>: bukan hari kerja, dan saldo cuti setiap karyawan berkurang 1 hari. Yang belum punya hak cuti tercatat meminjam. Yang tetap absen hari itu tidak dipotong. Menurut UU 27 Tahun 2026 Pasal 118 cuti bersama tidak mengurangi cuti tahunan, jadi pakai pilihan ini hanya bila sudah disepakati.</li><li><b>Tetap Masuk</b>: hari kerja biasa.</li></ul>
      <p><b>Atur Sekaligus</b> menerapkan satu pilihan ke semua cuti bersama tahun itu yang belum lewat. Setiap perubahan langsung menghitung ulang absensi, cuti, dan lembur pada tanggalnya. Titik tiga di tiap baris bisa membuatkan pengumumannya di Informasi, atau membuat pengecualian lewat <b>Beda Untuk Unit Tertentu</b>.</p>`],
    ['aturlibur', 'Mengatur Libur Per Unit Atau Orang', () => html`<p>Buka <b>Pengaturan, Hari Libur, Per Unit Atau Orang</b>, lalu tekan <b>Atur Libur</b>. Jalan pintasnya ada di menu <b>Lainnya</b> pada halaman karyawan dan di menu tiap unit di Struktur Organisasi.</p>
      <ol><li><b>Untuk Siapa</b>: centang divisi, departemen, atau seksinya. Untuk sebagian orang saja, pilih <b>Orang Tertentu</b> dan saring unitnya, misalnya Molded, supaya yang tampil hanya karyawan di sana.</li>
        <li><b>Kapan</b>: rentang tanggal, dan bila perlu hanya hari tertentu, misalnya setiap Sabtu.</li>
        <li><b>Diliburkan Sebagai</b>: dibayar, potong cuti masing-masing, tidak dibayar, atau tetap masuk.</li>
        <li>Periksa <b>Yang Terkena</b>. Untuk potong cuti, sisa cuti tiap orang ikut tampil, dan Anda memilih nasib yang saldonya tidak cukup. Yang ternyata sudah absen masuk pada tanggal itu ditandai.</li></ol>
      <p>Absensi, saldo cuti, jenis lembur, dan gaji ikut menyesuaikan. Bila beberapa pengaturan jatuh di tanggal yang sama, yang dipakai yang paling khusus: perorangan, seksi, departemen, divisi, lalu kalender perusahaan. Karyawan yang pindah unit tetap membawa libur yang sudah lewat dan mengikuti unit barunya mulai hari ini.</p>`],
    ['pinjam', 'Pinjam Cuti Untuk Karyawan Baru', () => html`<p>Isi <b>Jatah Cuti Setahun</b> karyawan baru dengan jatah penuhnya, bukan 0. Aplikasi menahannya sampai masa kerjanya cukup, dan selama itu karyawan hanya bisa mengajukan Pinjam Cuti.</p>
      <p>Batas hari dan masa kerjanya diatur di <b>Pengaturan, Cuti Dan Izin</b>. Kalau karyawan keluar sebelum hak cutinya mulai, daftar pemeriksaan gaji mengingatkan bahwa ia masih punya pinjaman.</p>`],
    ['catat', 'Mencatat Kehadiran, Izin, Dan Alfa', () => html`<p>Buka Kehadiran, <b>Catat Kehadiran</b>. Pilih statusnya (hadir, izin, sakit, cuti, dinas, alfa, dan lainnya), tanggalnya, lalu satu atau banyak karyawan sekaligus. Untuk rentang beberapa hari, centang <b>Pakai Jam Sesuai Jadwal</b> supaya jam tiap hari mengikuti jadwalnya. Mengeklik baris di tabel kehadiran membuka form yang sama untuk orang dan tanggal itu.</p>
      <h3>Tandai Alfa</h3><p><b>Tandai Alfa</b> mencari hari kerja yang tidak punya absen maupun pengajuan. Periksa daftarnya sebelum menandai, karena alfa memotong gaji. Penandaan otomatis setiap malam bisa dinyalakan di Pengaturan, Jam Kerja.</p>`],
    ['alurhr', 'Siapa Yang Menyetujui', () => html`<p><b>Pengaturan, Template Persetujuan</b> menunjukkan siapa yang memutuskan tiap jenis pengajuan. Di <b>Cek Alur</b>, pilih karyawan dan jenisnya untuk melihat namanya sebelum ada yang mengajukan.</p>${!isSuper() && html`<p>Template hanya bisa diubah Super Admin.</p>`}`],
    ['gaji', 'Menghitung Gaji', ({ rules }) => html`<ol>
      <li>Buka Penggajian, <b>Buka Periode</b>, lalu pilih bulannya. Gaji semua karyawan langsung dihitung.</li>
      <li>Selesaikan daftar pemeriksaan: pengajuan yang belum diputuskan, hari tanpa catatan, dan absen tanpa jam pulang.</li>
      <li>Klik nama karyawan untuk mengubah komponen, misalnya bonus atau potongan lain. Nilai yang Anda ubah berwarna kuning dan tidak tertimpa saat dihitung ulang; tombol putar mengembalikannya ke hitungan sistem.</li>
      <li>Tekan <b>Tutup Periode</b>. Slip terbit untuk karyawan dan lembur yang dibayar terkunci.</li>
      <li>Unduh <b>Daftar Transfer</b>, bayar lewat bank, lalu tekan <b>Tandai Dibayar</b>.</li></ol>
      <p>Kalau ada yang keliru setelah ditutup, pilih <b>Lainnya</b>, <b>Buka Kembali</b>. THR diisi lewat <b>Lainnya</b>, <b>Isi THR</b>.</p>
      <h3>Cara Hitung</h3><ul>
      <li>Upah sejam: ${rules.overtime.base === 'basic' ? 'gaji pokok' : 'gaji pokok dan tunjangan tetap'} dibagi ${decimal(rules.overtime.divisor)}. Lembur hari kerja ${tiersText(rules.overtime.workday)}.</li>
      <li>Alfa dan izin tidak dibayar: gaji pokok dan tunjangan tetap dibagi ${rules.attendance.divisor ? decimal(rules.attendance.divisor) : '21 hari, atau 25 hari bila masuk 6 hari seminggu'}, dikali jumlah hari.</li>
      <li>Masuk atau keluar di tengah periode: komponen bulanan dihitung sesuai hari kerja yang dijalani.</li>
      <li>PPh 21 memakai ${taxPolicy(rules).name}: tarif bulanan untuk Januari sampai November, dan hitungan setahun di Desember atau bulan terakhir bekerja.</li></ul>
      <p>Pemeriksaan gaji juga menandai upah di bawah ${rules.wage.label} (${rupiah(rules.wage.minimum)}), potongan yang terlalu besar, dan lembur yang melewati batas. Tanda itu hanya mengingatkan, angkanya tidak diubah.</p>`],
    ['aturan', 'Menyesuaikan Aturan Penggajian', () => html`<p>Buka <b>Pengaturan, Aturan Penggajian</b>. Angka awalnya mengikuti peraturan pemerintah, dan dasar hukumnya tertulis di bawah tiap isian. Semuanya boleh diubah; yang berbeda berwarna kuning dan bisa dikembalikan.</p>
      <h3>Saat Peraturan Berubah</h3><p>Tekan <b>Aturan Baru</b> dan pilih bulan mulainya, lalu ubah angkanya di sana. Gaji bulan-bulan sebelumnya tetap memakai aturan lama, jadi slip lama tidak ikut berubah.</p>
      <h3>Komponen Slip</h3><p>Nama, urutan, dan cara hitung setiap pendapatan dan potongan bisa diatur, dan komponen baru bisa ditambahkan. Pilih <b>Rumus Sendiri</b> untuk hitungan khusus, misalnya <code>nilai * min(hadir; 20)</code>.</p>
      <h3>Pajak</h3><p>Pilih kebijakan lama atau baru di bagian <b>Pajak</b>, lalu bandingkan akibatnya. Bila peraturannya berbeda dari yang tersedia, tekan <b>Salin Dan Ubah Sendiri</b> untuk menyusun PTKP dan tabel tarifnya.</p>
      <h3>Sebelum Menyimpan</h3><p>Bagian <b>Coba Hitung</b> menunjukkan slip satu karyawan dengan aturan yang sedang Anda ubah. Periode yang masih draf perlu dihitung ulang setelah aturan disimpan.</p>`],
    ['moderasi', 'Mengelola Informasi', () => html`<p>Tulisan karyawan masuk ke <b>Informasi, Menunggu Persetujuan</b>. Buka tulisannya, lalu tekan <b>Setujui</b> atau <b>Tolak</b> beserta alasannya. Nama yang menyetujui tertulis di bawah tulisan.</p>
      <p>Lewat <b>Lainnya</b> di halaman tulisan, HR bisa menyematkannya di paling atas (sehari, seminggu, sampai tanggal tertentu, atau selamanya), mencetak, menutup komentar, mengubah, atau menghapusnya. Panel <b>Sudah Dibaca</b> menunjukkan siapa yang belum membaca, berguna untuk peraturan baru.</p>`],
    ['kotak', 'Menanggapi Kritik Dan Saran', () => html`<p>Kiriman karyawan masuk ke <b>Kritik Dan Saran, Masuk</b>. Yang ditujukan ke satu HR hanya bisa dibuka orang itu. Pengirimnya tidak terlihat oleh siapa pun, sedangkan nama dan jabatan Anda tertulis di setiap balasan.</p>
      <p>Yang penting bisa disematkan, dan yang sudah beres ditandai selesai. Pengirim bisa membukanya lagi bila merasa belum beres.</p>`],
    ['laporan', 'Laporan', () => html`<p>Menu <b>Laporan</b> menampilkan ringkasan per divisi, departemen, atau seksi, dan mengunduh rekap absensi, lembur, payroll, daftar transfer, BPJS, PPh 21, saldo cuti, serta data karyawan sebagai Excel.</p>`],
    ['logo', 'Logo Dan Nama Aplikasi', () => html`<p>Buka <b>Pengaturan, Logo Dan Nama</b>, lalu pilih file logonya. Syaratnya diperiksa satu per satu, dan hasilnya terlihat di menu, layar masuk, tab browser, dan kop slip sebelum disimpan.</p>
      <p>Yang paling aman PNG transparan 512 x 512 piksel, atau logo memanjang 1200 x 300 piksel. Latar putih polos dibuat transparan sendiri.</p>`],
    ['tahunan', 'Yang Perlu Diperbarui Setiap Tahun', () => html`<ul>
      <li><b>Hari libur</b>: isi libur nasional dan cuti bersama setelah SKB 3 Menteri terbit, lalu pilih aturan tiap cuti bersama.</li>
      <li><b>Jadwal puasa</b>: buat sebelum Ramadan di Pengaturan, Jam Kerja.</li>
      <li><b>Upah minimum</b>: berganti setiap Januari. Buat aturan penggajian baru mulai Januari, lalu isi angkanya.</li>
      <li><b>Batas upah Jaminan Pensiun</b>: berubah setiap Maret. Buat aturan baru mulai Maret.</li>
      <li><b>Kebijakan pajak</b>: periksa setiap awal tahun di bagian Pajak.</li>
      <li><b>Status PTKP</b>: periksa tiap Januari untuk karyawan yang menikah atau bertambah tanggungan.</li>
      <li><b>Sisa cuti</b>: bila sisa tahun lalu boleh dibawa, tambahkan sebagai Penyesuaian di Saldo Cuti karyawan.</li></ul>`],
    ['aman', 'Riwayat Dan Cadangan', () => html`<p><b>Pengaturan, Riwayat Perubahan</b> mencatat siapa mengubah data karyawan, gaji, absensi, struktur organisasi, pengaturan libur, template persetujuan, aturan penggajian, dan pengaturan lain. Di halamannya masing-masing, setiap data juga mencantumkan siapa yang membuat dan terakhir mengubahnya. <b>Cadangan Data</b> mengunduh seluruh isi database; lakukan setiap selesai tutup gaji dan simpan di tempat yang aman.</p>`],
  ],
};
