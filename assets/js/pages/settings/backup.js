import { html } from '../../core/dom.js';
import { exportBackup } from '../../services/exports.js';
import { icon } from '../../ui/icon.js';
import { notice } from '../../ui/parts.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

export default settingsPage('cadangan', {
  view: () => html`
    <div class="section-head"><h2>Cadangan Data</h2></div>
    <div class="form-narrow">
      <p>Unduh seluruh isi database sebagai satu file Excel: karyawan, gaji, absensi, pengajuan, slip, dan pengaturan. Simpan di tempat yang aman karena isinya data pribadi dan gaji.</p>
      <p style="margin:18px 0 26px"><button class="btn" data-do="unduh">${icon('download')}Unduh Cadangan</button></p>
      ${notice('Paket gratis Supabase tidak membuat cadangan otomatis. Unduh cadangan setiap selesai tutup gaji, atau pakai paket Pro yang mencadangkan database setiap hari. Foto dan PDF lampiran tidak ikut dalam file ini.', { tone: 'warn', name: 'warn' })}
    </div>`,

  actions: {
    async unduh() {
      await exportBackup();
      toast('Cadangan diunduh.');
    },
  },
});
