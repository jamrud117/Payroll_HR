// Panduan: yang dipakai semua orang untuk dirinya sendiri

import { html } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { dateRange, listed } from '../../core/format.js';
import { app, isAdmin, scheduleOn } from '../../core/store.js';
import { groupDays, span } from '../../domain/workday.js';
import { planRail } from '../../ui/rail.js';

/** Jam kerja yang berlaku sekarang, dan jadwal khusus yang akan datang */
function hours() {
  const now = scheduleOn(today());
  const next = app.schedules.filter((s) => s.end_date && s.start_date > today()).reverse();
  const table = (s) => html`<div class="list week">${groupDays(s.days).map(({ label, day }) => html`<div class="row"><b class="week-day">${label}</b><span class="row-main">${planRail(day)}</span><span class="week-hours"><b>${span(day.start, day.end)}</b><small>${day.lunch ? `istirahat ${span(day.lunch.start, day.lunch.end)}` : 'tanpa istirahat'}</small></span></div>`)}</div>`;
  const breaks = now.water_break_minutes ? now.water_breaks.map((t) => t.slice(0, 5).replace(':', '.')) : [];
  const { late_tolerance_minutes: tolerance } = app.settings;
  return html`${now.end_date && html`<p>Sekarang berlaku jadwal <b>${now.name}</b>, ${dateRange(now.start_date, now.end_date)}.</p>`}
    ${table(now)}
    <p style="margin-top:1.2rem">${breaks.length > 0 && `Water break pukul ${listed(breaks)} selama ${now.water_break_minutes} menit, tetap dihitung sebagai jam kerja. `}${tolerance > 0 ? `Masuk sampai ${tolerance} menit setelah jam masuk belum dihitung telat.` : 'Masuk lewat dari jam masuk tercatat telat.'}</p>
    ${next.map((s) => html`<h3>${s.name}, ${dateRange(s.start_date, s.end_date)}</h3>${table(s)}`)}`;
}

export default {
  title: 'Sebagai Karyawan',
  topics: [
    ['jam', 'Jam Kerja', hours],
    ['absen', 'Absen Masuk Dan Pulang', () => html`<ol><li>Buka Beranda, lalu tekan <b>Absen Masuk</b> saat tiba.</li><li>Tekan <b>Absen Pulang</b> saat selesai bekerja. Kalau ternyata pulang lebih malam, tekan <b>Perbarui Jam Pulang</b>; yang dipakai adalah jam terakhir.</li></ol>
      <p>Jam yang tercatat selalu jam server, jadi tidak terpengaruh jam di HP atau komputer Anda.${app.settings.geofence_enabled && ` Absen hanya bisa dilakukan dalam jarak ${app.settings.geofence_radius_m} meter dari kantor, jadi izinkan akses lokasi saat diminta browser.`}</p>
      <h3>Pasang Di Layar HP</h3><p>Android: buka menu Chrome, pilih <b>Tambahkan ke layar utama</b>. iPhone: buka di Safari, tekan tombol Bagikan, pilih <b>Tambah ke Layar Utama</b>.</p>`],
    ['garis', 'Membaca Garis Hari', () => html`<p>Garis di bagian atas aplikasi menggambarkan satu hari kerja. Jarum kuning adalah waktu sekarang, bagian biru adalah water break, dan bagian kosong di tengah adalah jam istirahat. Pada catatan absensi, batang hijau adalah jam Anda di tempat kerja dan batang oranye adalah keterlambatan.</p>`],
    ['pengajuan', 'Cuti, Izin, Sakit, Dan Lainnya', () => html`<ol><li>Buka <b>Pengajuan</b>, tekan <b>Buat Pengajuan</b>, lalu pilih jenisnya.</li><li>Isi tanggal dan alasan. Untuk sakit, lampirkan foto surat dokter bila ada.</li><li>Tekan <b>Kirim Pengajuan</b>. Yang harus menyetujui langsung mendapat pemberitahuan.</li></ol>
      <p>Halaman pengajuan menunjukkan perjalanannya: siapa yang sudah menyetujui atau menolak, tanggal dan jamnya, dan siapa yang sedang ditunggu. Setelah diputuskan, buktinya bisa dicetak.</p>
      <p>Akhir pekan dan hari libur tidak dihitung, kecuali untuk cuti yang memang dihitung per hari kalender seperti cuti melahirkan. Di komputer, tanggalnya juga bisa dipilih dengan mengeklik kalender di sebelah kanan.</p>
      <p>Pengajuan yang masih menunggu bisa dibatalkan kapan saja. Yang sudah disetujui bisa dibatalkan sendiri selama tanggalnya belum tiba; sesudah itu hubungi HR.</p>`],
    ['saldo', 'Cuti Tahunan Dan Pinjam Cuti', () => html`<p>Hak cuti tahunan mulai setelah ${app.settings.leave_min_service_months} bulan bekerja. Sisa cuti Anda terlihat di Beranda dan di Pengajuan: satu kotak berarti satu hari.</p>
      <h3>Pinjam Cuti</h3><p>${app.settings.leave_advance_max > 0
      ? html`Sebelum hak cutinya mulai, Anda bisa meminjam paling banyak ${app.settings.leave_advance_max} hari. Pilih <b>Pinjam Cuti</b> di Buat Pengajuan. Hari yang dipinjam dipotong dari jatah tahun hak cuti Anda mulai.`
      : 'Perusahaan sedang tidak membuka pinjam cuti. Selama hak cuti belum mulai, gunakan Izin.'}</p>
      <h3>Cuti Bersama</h3><p>Cuti bersama belum tentu libur. HR menentukan tiap tanggalnya: libur, libur dan memotong saldo cuti, atau tetap masuk. Keputusannya terlihat di <b>Tanggal Penting</b>.</p>`],
    ['libursaya', 'Hari Libur Anda', () => html`<p>Selain libur nasional dan cuti bersama, HR bisa meliburkan divisi, departemen, seksi, atau orang tertentu. Libur yang mengenai Anda masuk lewat notifikasi, lalu tampil di <b>Tanggal Penting</b> dan <b>Absensi Saya</b> beserta nama yang mengaturnya.</p>
      <ul><li><b>Libur</b>: gaji tetap penuh dan saldo cuti tidak berkurang.</li><li><b>Libur, Potong Cuti</b>: memakai saldo cuti tahunan Anda. Kalau Anda tetap absen hari itu, cutinya tidak dipotong.</li><li><b>Libur Tidak Dibayar</b>: gaji dipotong per hari. Jumlahnya tertulis di slip.</li><li><b>Tetap Masuk</b>: hari libur yang menjadi hari kerja biasa untuk Anda.</li></ul>`],
    ['lembur', 'Lembur', () => html`<p>Pilih <b>Lembur</b> di Buat Pengajuan, lalu isi tanggal, jam, dan pekerjaannya. Aplikasi menentukan sendiri apakah itu hari kerja atau hari libur dan menampilkan perkiraan nilainya. Lembur dibayar setelah disetujui, di gaji periode yang sedang berjalan.</p>`],
    ['koreksi', 'Lupa Absen Atau Jamnya Salah', () => html`<p>Buka <b>Absensi Saya</b>, tekan <b>Koreksi Absen</b> pada tanggalnya, lalu isi jam yang benar beserta alasannya. Koreksi bisa diajukan sampai 31 hari ke belakang dan baru berlaku setelah disetujui.</p>`],
    ['informasi', 'Informasi Dan Komentar', () => html`<p>Menu <b>Informasi</b> berisi kabar libur, peraturan, dan acara. Yang belum dibaca bertanda titik merah, dan yang disematkan berada di paling atas sampai batas waktunya.</p>
      <ol><li>Tekan <b>Tulis Informasi</b>, pilih kategorinya, lalu isi judul dan isinya. Foto dan PDF bisa ditambahkan, paling banyak 5 file.</li><li>${isAdmin() ? html`Tekan <b>Tampilkan Sekarang</b>. Semua karyawan langsung mendapat pemberitahuan.` : html`Tekan <b>Kirim</b>. Tulisan tampil untuk semua karyawan setelah disetujui. Bila ditolak, perbaiki lewat <b>Ubah</b> lalu kirim lagi.`}</li></ol>
      <p>Komentar langsung tampil, dan boleh berisi foto atau PDF. Komentar Anda sendiri bisa dihapus kapan saja. Klik foto untuk memperbesarnya.</p>`],
    ['saran', 'Kritik Dan Saran', () => html`<p>Menu <b>Kritik Dan Saran</b> mengirim tulisan langsung ke HR tanpa nama Anda. Pilih untuk semua HR, atau satu orang HR saja.</p>
      <ul><li>HR hanya melihat isi dan tanggalnya. Di layar mereka Anda tertulis sebagai Pengirim.</li><li>HR yang membalas selalu tertulis nama, jabatan, dan jamnya. Anda bisa menjawab lagi, tetap tanpa nama.</li><li>Karyawan lain tidak bisa membukanya, dan Anda bisa menghapus percakapannya kapan saja.</li></ul>
      <p>Kritik dan saran tidak bisa dilampiri file, karena foto dan dokumen sering memuat identitas pembuatnya. Secara teknis hanya pemegang akun database Supabase yang bisa menelusuri pengirimnya, di luar aplikasi ini.</p>`],
    ['slip', 'Slip Gaji', () => html`<p>Slip muncul di menu <b>Slip Gaji</b> setelah HR menutup periode gaji. Semua angkanya sudah hasil akhir, dan kolom <b>Perhitungan</b> menunjukkan asalnya, misalnya 22 hari x Rp15.000.</p>
      <p>Kalender di atasnya menggambarkan bulan itu: kotak penuh berarti masuk kerja, batang di atasnya jam lembur, dan huruf untuk izin, sakit, cuti, alfa, atau libur tidak dibayar. Garis ganda di bawah gaji bersih menandai hitungan yang sudah ditutup.</p>
      <p>Tekan <b>Cetak Atau Simpan PDF</b> untuk mencetak, atau pilih tujuan Simpan sebagai PDF di jendela cetak. Hasilnya satu halaman A4 tanpa alamat web.</p>`],
    ['akun', 'Akun Dan Password', () => html`<p>Ganti password dan perbarui nomor HP, alamat, serta kontak darurat di <b>Profil Saya</b>. Divisi, departemen, dan seksi Anda diisi HR. Kalau lupa password, minta HR mereset akses Anda; HR akan memberi kode aktivasi baru untuk membuat password lagi.</p>`],
  ],
};
