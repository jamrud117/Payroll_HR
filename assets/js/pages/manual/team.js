// Panduan: atasan, HR, dan siapa pun yang ditunjuk menyetujui pengajuan

import { html } from '../../core/dom.js';
import { app, isAdmin, isLead } from '../../core/store.js';

export default {
  title: 'Mengurus Tim',
  topics: [

    ['setujui', 'Menyetujui Pengajuan', () => html`<p><b>Persetujuan</b> berisi pengajuan yang sedang menunggu keputusan Anda. Tekan <b>Setujui</b> atau <b>Tolak</b> pada barisnya, atau centang beberapa lalu setujui sekaligus. Penolakan wajib disertai alasan, dan alasan itu dikirim ke karyawan.</p>
      <p>Nama, jabatan, tanggal, dan jam Anda tertulis di pengajuannya dan dilihat karyawan. Bila persetujuannya bertahap, keputusan Anda meneruskannya ke orang berikutnya, dan <b>Menunggu Orang Lain</b> menunjukkan sampai di mana. Pengajuan yang selesai disetujui langsung masuk ke catatan absensi.</p>
      <p>Panel di samping daftar menunjukkan siapa saja yang tidak masuk dua minggu ke depan, supaya tidak terlalu banyak yang cuti bersamaan.</p>`],

    ['pantau', 'Memantau Kehadiran', () => html`<p><b>Kehadiran</b> menampilkan siapa yang sudah masuk, telat, atau tidak masuk pada tanggal mana pun, dan berubah sendiri saat ada yang absen. Yang sedang diliburkan HR tertulis Libur, jadi tidak dihitung belum absen. Catatan yang diisi atau diubah orang lain menyebut nama pencatatnya.</p>
      <p><b>Rekap Bulanan</b> menampilkan seluruh bulan dalam satu tabel, bisa disaring per unit, dicetak, atau diunduh sebagai Excel.</p>${!isAdmin() && html`<p>Yang terlihat adalah karyawan di ${app.units.get(app.me.unit_id)?.name ?? 'unit Anda'}, termasuk semua unit di dalamnya.</p>`}`, isLead],
  ],
};
