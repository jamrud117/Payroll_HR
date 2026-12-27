import { $, html } from '../../core/dom.js';
import { app } from '../../core/store.js';
import { savePolicy } from '../../services/settings.js';
import { field, money, section, select, toggle, validate } from '../../ui/form.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const CUTOFF = [[0, 'Akhir Bulan'], ...Array.from({ length: 28 }, (_, i) => [i + 1, `Tanggal ${i + 1}`])];
const NUMBERS = ['cutoff_day', 'overtime_divisor', 'overtime_meal_hours', 'daily_divisor', 'bpjs_health_rate', 'bpjs_health_company', 'bpjs_jht_rate', 'bpjs_jht_company', 'bpjs_jp_rate', 'bpjs_jp_company', 'bpjs_jkk_company', 'bpjs_jkm_company'];

export default settingsPage('penggajian', {
  view() {
    const p = app.settings.payroll_policy;
    const rate = (name, label, help) => field({ name, type: 'number', label, value: p[name], min: 0, max: 100, step: 0.01, suffix: '%', span: 6, required: true, help });
    const count = (name, label, suffix, help) => field({ name, type: 'number', label, value: p[name], min: 1, max: 744, step: 'any', suffix, span: 6, required: true, help });
    return html`<form data-do="simpan" novalidate><div class="form-cols"><div>
      ${section('Periode', '', html`<div class="grid">${select({ name: 'cutoff_day', label: 'Tutup Buku Absensi', value: p.cutoff_day, options: CUTOFF, span: 6, help: 'Akhir bulan: gaji Januari memakai absensi 1 sampai 31 Januari. Tanggal 25: gaji Januari memakai absensi 26 Desember sampai 25 Januari.' })}</div>`)}
      ${section('Lembur', 'Hari kerja: jam pertama 1,5 kali upah sejam, jam berikutnya 2 kali.', html`<div class="grid">
        ${select({ name: 'overtime_base', label: 'Dasar Upah Sejam', value: p.overtime_base, options: [['basic', 'Gaji Pokok'], ['basic_fixed', 'Gaji Pokok + Tunjangan Jabatan']], span: 6, help: 'UU 27 Tahun 2026 Pasal 116 memakai upah pokok ditambah tunjangan tetap. Pilihan Gaji Pokok mengikuti kebiasaan perusahaan sebelumnya.' })}
        ${count('overtime_divisor', 'Pembagi Upah Sejam', 'jam', 'Upah sejam = dasar upah dibagi angka ini. Angka resminya 173.')}
        ${select({ name: 'overtime_holiday', label: 'Lembur Hari Libur', value: p.overtime_holiday, options: [['flat', 'Semua Jam 2 Kali'], ['tiered', 'Berjenjang 2, 3, Dan 4 Kali']], span: 6, help: 'Berjenjang sesuai UU 27 Tahun 2026 Pasal 125 untuk 5 hari kerja: jam ke-1 sampai ke-8 dibayar 2 kali, jam ke-9 dibayar 3 kali, jam ke-10 sampai ke-12 dibayar 4 kali.' })}
        <div class="c-6"></div>
        ${money({ name: 'overtime_meal_amount', label: 'Uang Makan Lembur', value: p.overtime_meal_amount, span: 6 })}
        ${count('overtime_meal_hours', 'Dibayar Setiap', 'jam lembur', 'Dihitung dari jumlah jam lembur sebulan, dibulatkan ke bawah. Contoh: 5 jam dengan kelipatan 2 jam dibayar 2 kali.')}</div>`)}
      ${section('Kehadiran', 'Cuti yang menggugurkan premi diatur di Cuti Dan Izin.', html`
        ${toggle({ name: 'absence_deduction', label: 'Alfa Dan Izin Tidak Dibayar Memotong Gaji', checked: p.absence_deduction })}
        ${toggle({ name: 'premium_void_absent', label: 'Alfa Menggugurkan Premi Kehadiran', checked: p.premium_void_absent })}
        ${toggle({ name: 'premium_void_late', label: 'Telat Menggugurkan Premi Kehadiran', checked: p.premium_void_late })}
        <div class="grid" style="margin-top:1.8rem">
          ${count('daily_divisor', 'Pembagi Upah Sehari', 'hari', 'Potongan alfa sehari = gaji pokok ditambah tunjangan jabatan, dibagi angka ini. Umumnya 21 untuk 5 hari kerja dan 25 untuk 6 hari kerja.')}<div class="c-6"></div>
          ${select({ name: 'late_deduction', label: 'Potongan Telat', value: p.late_deduction, options: [['none', 'Tidak Ada'], ['per_minute', 'Per Menit'], ['per_event', 'Per Kejadian']], span: 6, change: 'telat' })}
          <div class="c-6" data-late>${money({ name: 'late_deduction_amount', label: 'Besar Potongan', value: p.late_deduction_amount })}</div></div>`)}
      </div><div>
      ${section('BPJS', 'Dihitung dari gaji pokok dan tunjangan jabatan.', html`<div class="grid">
        ${rate('bpjs_health_rate', 'Kesehatan, Karyawan')}${rate('bpjs_health_company', 'Kesehatan, Perusahaan')}
        ${money({ name: 'bpjs_health_cap', label: 'Batas Upah BPJS Kesehatan', value: p.bpjs_health_cap, span: 6 })}<div class="c-6"></div>
        ${rate('bpjs_jht_rate', 'JHT, Karyawan')}${rate('bpjs_jht_company', 'JHT, Perusahaan')}
        ${rate('bpjs_jp_rate', 'JP, Karyawan')}${rate('bpjs_jp_company', 'JP, Perusahaan')}
        ${money({ name: 'bpjs_jp_cap', label: 'Batas Upah Jaminan Pensiun', value: p.bpjs_jp_cap, span: 6, help: 'Berubah setiap bulan Maret. Cek pengumuman BPJS Ketenagakerjaan, lalu perbarui angka ini.' })}<div class="c-6"></div>
        ${rate('bpjs_jkk_company', 'JKK, Perusahaan', 'Mengikuti tingkat risiko perusahaan: 0,24 / 0,54 / 0,89 / 1,27 / 1,74 persen. Samakan dengan yang tertera di tagihan BPJS Ketenagakerjaan perusahaan.')}${rate('bpjs_jkm_company', 'JKM, Perusahaan')}</div>`)}
      ${section('PPh Pasal 21', '', html`<div class="grid">${select({ name: 'tax_method', label: 'Cara Hitung', value: p.tax_method, options: [['ter', 'Otomatis (TER Dan Tahunan)'], ['manual', 'Diisi Manual']], span: 6, help: 'Otomatis: Januari sampai November memakai tarif efektif rata-rata, Desember atau bulan terakhir bekerja dihitung ulang setahun dengan tarif Pasal 17. Hasilnya tetap bisa diubah di slip.' })}</div>`)}
      </div></div>
      <div class="form-foot"><button class="btn">Simpan Perubahan</button></div></form>`;
  },

  ready: (root) => adapt(root),

  actions: {
    telat: (el, ctx) => adapt(ctx.root),
    async simpan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      for (const key of NUMBERS) d[key] = Number(d[key]);
      await savePolicy(d);
      toast('Aturan penggajian disimpan. Periode yang masih draf perlu dihitung ulang.');
      ctx.draw();
    },
  },
});

function adapt(root) {
  $('[data-late]', root).hidden = $('[name="late_deduction"]', root).value === 'none';
}
