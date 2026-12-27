// Panduan pemakaian di dalam aplikasi. Perbarui di sini setiap kali fitur berubah.

import { $, html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateRange } from '../core/format.js';
import { app, isAdmin, isApprover, scheduleOn } from '../core/store.js';
import { groupDays, span } from '../domain/workday.js';
import { pageHead } from '../ui/parts.js';
import { planRail } from '../ui/rail.js';

/** Jam kerja yang berlaku sekarang, dan jadwal khusus yang akan datang */
function hours() {
  const now = scheduleOn(today());
  const next = app.schedules.filter((s) => s.end_date && s.start_date > today()).reverse();
  const table = (s) => html`<div class="list week">${groupDays(s.days).map(({ label, day }) => html`<div class="row"><b class="week-day">${label}</b><span class="row-main">${planRail(day)}</span><span class="week-hours"><b>${span(day.start, day.end)}</b><small>${day.lunch ? `istirahat ${span(day.lunch.start, day.lunch.end)}` : 'tanpa istirahat'}</small></span></div>`)}</div>`;
  const breaks = now.water_break_minutes ? now.water_breaks.map((t) => t.slice(0, 5).replace(':', '.')) : [];
  const { late_tolerance_minutes: tolerance } = app.settings;
  return html`${now.end_date && html`<p>Sekarang berlaku jadwal <b>${now.name}</b>, ${dateRange(now.start_date, now.end_date)}.</p>`}
    ${table(now)}
    <p style="margin-top:1.2rem">${breaks.length > 0 && `Water break pukul ${breaks.join(' dan ')} selama ${now.water_break_minutes} menit, tetap dihitung sebagai jam kerja. `}${tolerance > 0 ? `Masuk sampai ${tolerance} menit setelah jam masuk belum dihitung telat.` : 'Masuk lewat dari jam masuk tercatat telat.'}</p>
    ${next.map((s) => html`<h3>${s.name}, ${dateRange(s.start_date, s.end_date)}</h3>${table(s)}`)}`;
}

const FOR_ALL = [
  ['jam', 'Jam Kerja', hours],
  ['absen', 'Absen Masuk Dan Pulang', () => html`<ol><li>Buka Beranda, lalu tekan <b>Absen Masuk</b> saat tiba.</li><li>Tekan <b>Absen Pulang</b> saat selesai bekerja. Kalau ternyata pulang lebih malam, tekan <b>Perbarui Jam Pulang</b>; yang dipakai adalah jam terakhir.</li></ol>
    <p>Jam yang tercatat selalu jam server, jadi tidak terpengaruh jam di HP atau komputer Anda.${app.settings.geofence_enabled && ` Absen hanya bisa dilakukan dalam jarak ${app.settings.geofence_radius_m} meter dari kantor, jadi izinkan akses lokasi saat diminta browser.`}</p>
    <h3>Pasang Di Layar HP</h3><p>Android: buka menu Chrome, pilih <b>Tambahkan ke layar utama</b>. iPhone: buka di Safari, tekan tombol Bagikan, pilih <b>Tambah ke Layar Utama</b>.</p>`],
  ['garis', 'Membaca Garis Hari', () => html`<p>Garis di bagian atas aplikasi menggambarkan satu hari kerja. Jarum kuning adalah waktu sekarang, bagian biru adalah water break, dan bagian kosong di tengah adalah jam istirahat. Pada catatan absensi, batang hijau adalah jam Anda di tempat kerja dan batang oranye adalah keterlambatan.</p>`],
  ['pengajuan', 'Cuti, Izin, Sakit, Dan Lainnya', () => html`<ol><li>Buka <b>Pengajuan</b>, tekan <b>Buat Pengajuan</b>, lalu pilih jenisnya.</li><li>Isi tanggal dan alasan. Untuk sakit, lampirkan foto surat dokter bila ada.</li><li>Tekan <b>Kirim Pengajuan</b>. Atasan dan HR langsung mendapat pemberitahuan.</li></ol>
    <p>Akhir pekan dan hari libur tidak dihitung, kecuali untuk cuti yang memang dihitung per hari kalender seperti cuti melahirkan. Di komputer, tanggalnya juga bisa dipilih dengan mengeklik kalender di sebelah kanan.</p>
    <p>Pengajuan yang masih menunggu bisa dibatalkan kapan saja. Yang sudah disetujui bisa dibatalkan sendiri selama tanggalnya belum tiba; sesudah itu hubungi HR.</p>`],
  ['saldo', 'Cuti Tahunan Dan Pinjam Cuti', () => html`<p>Hak cuti tahunan mulai setelah ${app.settings.leave_min_service_months} bulan bekerja. Sisa cuti Anda terlihat di Beranda dan di Pengajuan: satu kotak berarti satu hari.</p>
    <h3>Pinjam Cuti</h3><p>${app.settings.leave_advance_max > 0
    ? html`Sebelum hak cutinya mulai, Anda bisa meminjam paling banyak ${app.settings.leave_advance_max} hari. Pilih <b>Pinjam Cuti</b> di Buat Pengajuan. Yang memutuskan selalu HR, dan hari yang dipinjam dipotong dari jatah tahun hak cuti Anda mulai.`
    : 'Perusahaan sedang tidak membuka pinjam cuti. Selama hak cuti belum mulai, gunakan Izin.'}</p>
    <h3>Cuti Bersama</h3><p>Cuti bersama belum tentu libur. HR menentukan tiap tanggalnya: libur, libur dan memotong saldo cuti, atau tetap masuk. Keputusannya terlihat di <b>Tanggal Penting</b>. Kalau Anda tetap absen pada cuti bersama yang memotong saldo, cuti Anda tidak dipotong.</p>`],
  ['informasi', 'Informasi Dan Komentar', () => html`<p>Menu <b>Informasi</b> berisi kabar libur, peraturan, dan acara. Yang belum dibaca bertanda titik merah.</p>
    <ol><li>Tekan <b>Tulis Informasi</b>, pilih kategorinya, lalu isi judul dan isinya. Foto dan PDF bisa ditambahkan, paling banyak 5 file.</li><li>${isAdmin() ? html`Tekan <b>Tampilkan Sekarang</b>. Semua karyawan langsung mendapat pemberitahuan.` : html`Tekan <b>Kirim Ke HR</b>. Tulisan tampil untuk semua karyawan setelah disetujui. Bila ditolak, perbaiki lewat <b>Ubah</b> lalu kirim lagi.`}</li></ol>
    <p>Komentar langsung tampil, dan boleh berisi foto atau PDF. Komentar Anda sendiri bisa dihapus kapan saja. Klik foto untuk memperbesarnya.</p>`],
  ['lembur', 'Lembur', () => html`<p>Pilih <b>Lembur</b> di Buat Pengajuan, lalu isi tanggal, jam, dan pekerjaannya. Aplikasi menentukan sendiri apakah itu hari kerja atau hari libur dan menampilkan perkiraan nilainya. Lembur dibayar setelah disetujui, di gaji periode yang sedang berjalan.</p>`],
  ['koreksi', 'Lupa Absen Atau Jamnya Salah', () => html`<p>Buka <b>Absensi Saya</b>, tekan <b>Koreksi Absen</b> pada tanggalnya, lalu isi jam yang benar beserta alasannya. Koreksi bisa diajukan sampai 31 hari ke belakang dan baru berlaku setelah disetujui.</p>`],
  ['slip', 'Slip Gaji', () => html`<p>Slip muncul di menu <b>Slip Gaji</b> setelah HR menutup periode gaji. Tekan <b>Cetak Atau Simpan PDF</b> untuk mencetak, atau pilih tujuan Simpan sebagai PDF di jendela cetak.</p>`],
  ['akun', 'Akun Dan Password', () => html`<p>Ganti password dan perbarui nomor HP, alamat, serta kontak darurat di <b>Profil Saya</b>. Departemen yang tampil di bawah nama Anda diisi HR di data karyawan. Kalau lupa password, minta HR mereset akses Anda; HR akan memberi kode aktivasi baru untuk membuat password lagi.</p>`],
];

const FOR_APPROVER = [
  ['setujui', 'Menyetujui Pengajuan', () => html`<p>Buka <b>Persetujuan</b>. Tekan <b>Setujui</b> atau <b>Tolak</b> pada barisnya, atau centang beberapa lalu setujui sekaligus. Penolakan wajib disertai alasan, dan alasan itu dikirim ke karyawan.</p>
    <p>${isAdmin() ? 'HR bisa memutuskan semua pengajuan.' : 'Anda memutuskan pengajuan karyawan di departemen Anda. Pengajuan sesama atasan diputuskan HR.'} Pengajuan yang disetujui langsung masuk ke catatan absensi.</p>
    <p>Pinjam Cuti hanya diputuskan HR. Panel di samping daftar menunjukkan siapa saja yang tidak masuk dua minggu ke depan, supaya tidak terlalu banyak yang cuti bersamaan.</p>`],
  ['pantau', 'Memantau Kehadiran', () => html`<p><b>Kehadiran</b> menampilkan siapa yang sudah masuk, telat, atau tidak masuk pada tanggal mana pun, dan berubah sendiri saat ada yang absen. <b>Rekap Bulanan</b> menampilkan seluruh bulan dalam satu tabel dan bisa diunduh sebagai Excel.</p>`],
];

const FOR_HR = [
  ['mulai', 'Mulai Memakai Aplikasi', () => html`<ol>
    <li>Periksa <b>Pengaturan</b>: nama perusahaan, jam kerja tiap hari, hari libur, dan aturan penggajian.</li>
    <li>Masukkan karyawan. Untuk banyak karyawan sekaligus, buka Karyawan, <b>Lainnya</b>, <b>Impor Dari Excel</b>, lalu isi templatnya.</li>
    <li>Buat kode aktivasi: satu per satu dari halaman karyawan, atau sekaligus lewat <b>Lainnya</b>, <b>Buat Kode Aktivasi</b>.</li>
    <li>Bagikan kode ke tiap karyawan. Mereka membuka aplikasi, memilih <b>Aktivasi Akun</b>, lalu membuat password sendiri.</li>
    <li>Sesuaikan sisa cuti yang sudah terpakai di bagian <b>Saldo Cuti</b> pada halaman tiap karyawan.</li></ol>
    <p>Sebaiknya mulai di awal bulan. Supaya PPh 21 bulan Desember bisa dihitung otomatis, slip Januari sampai November tahun itu harus ada di aplikasi.</p>`],
  ['karyawan', 'Data Karyawan', () => html`<p>Halaman karyawan memuat data kerja, gaji, data pribadi, saldo cuti, dokumen, dan absensi terakhir. Data gaji, NIK, rekening, dan dokumen hanya terlihat oleh HR dan karyawan itu sendiri.</p>
    <h3>Karyawan Keluar</h3><p>Ubah statusnya menjadi <b>Nonaktif</b> dan isi tanggal keluarnya. Ia tidak bisa masuk lagi, riwayatnya tetap tersimpan, dan gaji terakhirnya dihitung prorata.</p>
    <h3>Peran</h3><p><b>Atasan</b> melihat kehadiran dan menyetujui pengajuan karyawan di departemen yang sama. <b>HR</b> melihat dan mengubah semuanya, termasuk gaji.</p>`],
  ['jadwal', 'Mengatur Jam Kerja Dan Jadwal Puasa', () => html`<p>Buka <b>Pengaturan, Jam Kerja</b>. Setiap hari punya jam masuk, istirahat, dan pulang sendiri. Telat, pulang cepat, setengah hari, dan lembur dihitung dari jadwal pada tanggalnya.</p>
    <h3>Bulan Puasa</h3><ol><li>Tekan <b>Jadwal Puasa</b>. Tanggalnya sudah diperkirakan dari Idul Fitri di Hari Libur; sesuaikan setelah penetapan pemerintah.</li><li>Ubah jam masuk, istirahat, dan pulang tiap hari, termasuk Jumat, lalu simpan.</li><li>Jadwal berlaku sendiri mulai tanggal awalnya dan kembali ke jadwal biasa sesudah tanggal akhirnya.</li></ol>
    <h3>Mengubah Jadwal Biasa</h3><p>Tekan <b>Ubah Jadwal</b> dan pilih tanggal mulai berlakunya. Absensi sebelum tanggal itu tetap memakai jam yang lama.</p>`],
  ['libur', 'Hari Libur Dan Cuti Bersama', () => html`<p>Buka <b>Pengaturan, Hari Libur Dan Cuti Bersama</b>. Untuk setiap cuti bersama, pilih salah satu:</p>
    <ul><li><b>Libur</b>: bukan hari kerja, saldo cuti tidak berkurang.</li><li><b>Libur, Potong Cuti</b>: bukan hari kerja, dan saldo cuti setiap karyawan berkurang 1 hari. Yang belum punya hak cuti tercatat meminjam. Yang tetap absen hari itu tidak dipotong.</li><li><b>Tetap Masuk</b>: hari kerja biasa.</li></ul>
    <p><b>Atur Sekaligus</b> menerapkan satu pilihan ke semua cuti bersama tahun itu yang belum lewat. Setiap perubahan langsung menghitung ulang absensi, cuti, dan lembur pada tanggalnya. Menu titik tiga di tiap baris bisa membuatkan pengumumannya di Informasi.</p>`],
  ['pinjam', 'Pinjam Cuti Untuk Karyawan Baru', () => html`<p>Isi <b>Jatah Cuti Setahun</b> karyawan baru dengan jatah penuhnya, bukan 0. Aplikasi menahannya sampai masa kerjanya cukup, dan selama itu karyawan hanya bisa mengajukan Pinjam Cuti yang masuk ke Persetujuan HR.</p>
    <p>Batas hari dan masa kerjanya diatur di <b>Pengaturan, Cuti Dan Izin</b>. Kalau karyawan keluar sebelum hak cutinya mulai, daftar pemeriksaan gaji mengingatkan bahwa ia masih punya pinjaman.</p>`],
  ['moderasi', 'Mengelola Informasi', () => html`<p>Tulisan karyawan masuk ke <b>Informasi, Menunggu Persetujuan</b>. Buka tulisannya, lalu tekan <b>Setujui Dan Tampilkan</b> atau <b>Tolak</b> beserta alasannya.</p>
    <p>Lewat <b>Lainnya</b> di halaman tulisan, HR bisa menyematkannya di paling atas, menutup komentar, mengubah, atau menghapusnya. Panel <b>Sudah Dibaca</b> menunjukkan siapa yang belum membaca, berguna untuk peraturan baru.</p>`],
  ['catat', 'Mencatat Kehadiran, Izin, Dan Alfa', () => html`<p>Buka Kehadiran, <b>Catat Kehadiran</b>. Pilih statusnya (hadir, izin, sakit, cuti, dinas, alfa, dan lainnya), tanggalnya, lalu satu atau banyak karyawan sekaligus. Untuk rentang beberapa hari, centang <b>Pakai Jam Sesuai Jadwal</b> supaya jam tiap hari mengikuti jadwalnya. Mengeklik baris di tabel kehadiran membuka form yang sama untuk orang dan tanggal itu.</p>
    <h3>Tandai Alfa</h3><p><b>Tandai Alfa</b> mencari hari kerja yang tidak punya absen maupun pengajuan. Periksa daftarnya sebelum menandai, karena alfa memotong gaji. Penandaan otomatis setiap malam bisa dinyalakan di Pengaturan, Jam Kerja.</p>`],
  ['gaji', 'Menghitung Gaji', () => html`<ol>
    <li>Buka Penggajian, <b>Buka Periode</b>, lalu pilih bulannya. Gaji semua karyawan langsung dihitung.</li>
    <li>Selesaikan daftar pemeriksaan: pengajuan yang belum diputuskan, hari tanpa catatan, dan absen tanpa jam pulang.</li>
    <li>Klik nama karyawan untuk mengubah komponen, misalnya bonus atau potongan lain. Nilai yang Anda ubah berwarna kuning dan tidak tertimpa saat dihitung ulang; tombol putar mengembalikannya ke hitungan sistem.</li>
    <li>Tekan <b>Tutup Periode</b>. Slip terbit untuk karyawan dan lembur yang dibayar terkunci.</li>
    <li>Unduh <b>Daftar Transfer</b>, bayar lewat bank, lalu tekan <b>Tandai Dibayar</b>.</li></ol>
    <p>Kalau ada yang keliru setelah ditutup, pilih <b>Lainnya</b>, <b>Buka Kembali</b>. THR diisi lewat <b>Lainnya</b>, <b>Isi THR</b>.</p>
    <h3>Cara Hitung</h3><ul>
    <li>Lembur hari kerja: jam pertama 1,5 kali upah sejam, berikutnya 2 kali. Upah sejam adalah dasar upah dibagi ${app.settings.payroll_policy.overtime_divisor}.</li>
    <li>Alfa dan izin tidak dibayar: gaji pokok ditambah tunjangan jabatan, dibagi ${app.settings.payroll_policy.daily_divisor}, dikali jumlah hari.</li>
    <li>Masuk atau keluar di tengah periode: gaji dan tunjangan tetap dihitung sesuai hari kerja yang dijalani.</li>
    <li>PPh 21: tarif efektif rata-rata untuk Januari sampai November, dan hitungan setahun dengan tarif Pasal 17 di Desember atau bulan terakhir bekerja.</li></ul>
    <p>Semua aturan ini bisa diubah di Pengaturan, Penggajian.</p>`],
  ['laporan', 'Laporan', () => html`<p>Menu <b>Laporan</b> menampilkan ringkasan per departemen dan mengunduh rekap absensi, lembur, payroll, daftar transfer, BPJS, PPh 21, saldo cuti, serta data karyawan sebagai Excel.</p>`],
  ['tahunan', 'Yang Perlu Diperbarui Setiap Tahun', () => html`<ul>
    <li><b>Hari libur</b>: isi libur nasional dan cuti bersama setelah SKB 3 Menteri terbit, lalu pilih aturan tiap cuti bersama.</li>
    <li><b>Jadwal puasa</b>: buat sebelum Ramadan di Pengaturan, Jam Kerja.</li>
    <li><b>Batas upah Jaminan Pensiun</b>: berubah setiap Maret, perbarui di Pengaturan, Penggajian.</li>
    <li><b>Status PTKP</b>: periksa tiap Januari untuk karyawan yang menikah atau bertambah tanggungan.</li>
    <li><b>Sisa cuti</b>: bila sisa tahun lalu boleh dibawa, tambahkan sebagai Penyesuaian di Saldo Cuti karyawan.</li></ul>`],
  ['aman', 'Riwayat Dan Cadangan', () => html`<p><b>Pengaturan, Riwayat Perubahan</b> mencatat siapa mengubah data karyawan, gaji, absensi, dan pengaturan. <b>Cadangan Data</b> mengunduh seluruh isi database; lakukan setiap selesai tutup gaji dan simpan di tempat yang aman.</p>`],
];

export default {
  view() {
    const topics = [...FOR_ALL, ...(isApprover() ? FOR_APPROVER : []), ...(isAdmin() ? FOR_HR : [])];
    return html`<div class="split">
      <div class="split-nav">${pageHead('Panduan')}<nav class="subnav" aria-label="Isi Panduan">${topics.map(([id, title]) => html`<a href="#topik-${id}" data-do="ke" data-id="${id}">${title}</a>`)}</nav></div>
      <div class="split-main"><div class="manual">${topics.map(([id, title, body]) => html`<section id="topik-${id}"><h2>${title}</h2>${body()}</section>`)}</div></div>
    </div>`;
  },

  actions: {
    ke(el, ctx, event) {
      event.preventDefault();
      $(`#topik-${el.dataset.id}`, ctx.root).scrollIntoView({ behavior: 'smooth' });
    },
  },
};
