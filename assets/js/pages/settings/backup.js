import { html } from '../../core/dom.js';
import { number } from '../../core/format.js';
import { exportBackup } from '../../services/exports.js';
import { countRows } from '../../services/settings.js';
import { icon } from '../../ui/icon.js';
import { notice, stat } from '../../ui/parts.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const CONTENT = {
  employees: 'Karyawan', attendance: 'Catatan Absensi', leave_requests: 'Cuti Dan Izin', overtime_requests: 'Lembur', attendance_corrections: 'Koreksi Absen', payslips: 'Slip Gaji', posts: 'Informasi', post_comments: 'Komentar', audit_logs: 'Riwayat Perubahan',
};

export default settingsPage('cadangan', {
  tables: [],

  load: async () => ({ counts: await countRows(Object.keys(CONTENT)) }),

  view: ({ counts }) => html`<div class="columns is-roomy">
    <section class="section"><div class="section-head"><h2>Cadangan Data</h2></div>
      <p>Unduh seluruh isi database sebagai satu file Excel: karyawan, gaji, absensi, pengajuan, slip, informasi, dan pengaturan. Simpan di tempat yang aman karena isinya data pribadi dan gaji.</p>
      <p style="margin-top:1.8rem"><button class="btn" data-do="unduh">${icon('download')}Unduh Cadangan</button></p></section>
    <section class="section"><div class="section-head"><h2>Kapan Perlu Dicadangkan</h2></div>
      <ul class="tips"><li>Setiap selesai menutup gaji.</li><li>Sebelum menjalankan ulang setup.sql atau mengganti versi aplikasi.</li></ul>
      <div style="margin-top:1.8rem">${notice('Paket gratis Supabase tidak membuat cadangan otomatis. Paket Pro mencadangkan database setiap hari. Foto dan PDF lampiran tidak ikut dalam file ini.', { tone: 'warn', name: 'warn' })}</div></section></div>
    <section class="section"><div class="section-head"><h2>Isi Database Saat Ini</h2></div><dl class="stats">${Object.values(CONTENT).map((label, i) => stat(label, number(counts[i])))}</dl></section>`,

  actions: {
    async unduh() {
      await exportBackup();
      toast('Cadangan diunduh.');
    },
  },
});
