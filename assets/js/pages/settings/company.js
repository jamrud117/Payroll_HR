import { $, html } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { dayMonth } from '../../core/format.js';
import { getPosition } from '../../core/geo.js';
import { app, scheduleOn } from '../../core/store.js';
import { groupDays, span } from '../../domain/workday.js';
import { listDepartments } from '../../services/employees.js';
import { saveSettings } from '../../services/settings.js';
import { field, section, select, textarea, toggle, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const ZONES = [['Asia/Jakarta', 'WIB (Jakarta)'], ['Asia/Makassar', 'WITA (Makassar)'], ['Asia/Jayapura', 'WIT (Jayapura)']];

export default settingsPage('perusahaan', {
  load: async () => ({ departments: await listDepartments() }),

  view({ departments }) {
    const s = app.settings;
    return html`<form data-do="simpan" novalidate><div class="form-cols">
      ${section('Perusahaan', 'Tampil di menu, layar masuk, dan slip gaji.', html`<div class="grid">
        ${field({ name: 'company_name', label: 'Nama Perusahaan', value: s.company_name, required: true })}
        ${textarea({ name: 'company_address', label: 'Alamat', value: s.company_address, optional: true, maxlength: 300 })}
        ${select({ name: 'timezone', label: 'Zona Waktu', value: s.timezone, options: ZONES, span: 6 })}</div>`)}
      ${section('Lokasi Absen', 'Bila dinyalakan, absen masuk dan pulang hanya bisa dilakukan di sekitar kantor. Karyawan yang sedang dinas luar tetap bisa absen dari mana saja.', html`
        ${toggle({ name: 'geofence_enabled', label: 'Wajib Absen Di Lokasi Kantor', checked: s.geofence_enabled, change: 'lokasi', help: 'Browser akan meminta izin lokasi saat karyawan absen. Akurasi GPS di dalam gedung bisa meleset puluhan meter, jadi beri jarak yang cukup.' })}
        <div class="grid" data-place style="margin-top:1.8rem">
          ${field({ name: 'office_lat', type: 'number', label: 'Garis Lintang', value: s.office_lat, min: -90, max: 90, step: 'any', span: 6 })}
          ${field({ name: 'office_lng', type: 'number', label: 'Garis Bujur', value: s.office_lng, min: -180, max: 180, step: 'any', span: 6 })}
          ${field({ name: 'geofence_radius_m', type: 'number', label: 'Jarak Paling Jauh', value: s.geofence_radius_m, min: 30, max: 5000, suffix: 'meter', span: 6 })}
          <div class="field"><div style="display:flex;gap:.9rem;flex-wrap:wrap"><button type="button" class="btn btn-quiet btn-sm" data-do="di_sini">${icon('pin')}Pakai Lokasi Saya Sekarang</button><a class="btn btn-quiet btn-sm" data-map target="_blank" rel="noopener">Lihat Di Peta</a></div></div>
        </div>`)}</div>
      <div class="form-foot"><button class="btn">Simpan Perubahan</button></div></form>
      <section class="section"><div class="section-head"><h2>Yang Sedang Berlaku</h2></div><div class="types">${current(departments.length).map(([href, name, title, note]) => html`<a class="row" href="#/pengaturan/${href}"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${title}</b><small>${note}</small></span>${icon('right')}</a>`)}</div></section>`;
  },

  ready: (root) => adapt(root),

  actions: {
    lokasi: (el, ctx) => adapt(ctx.root),
    async di_sini(el, ctx) {
      const at = await getPosition();
      const { office_lat: lat, office_lng: lng } = $('form', ctx.root).elements;
      for (const [input, value] of [[lat, at.lat], [lng, at.lng]]) {
        input.value = value.toFixed(6);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      adapt(ctx.root);
      toast(`Lokasi terisi, akurasi sekitar ${at.accuracy} meter.`);
    },
    async simpan(form, ctx) {
      const place = (key) => (d) => (d.geofence_enabled && !d[key] ? 'Wajib diisi bila lokasi absen dinyalakan.' : '');
      const d = validate(form, { office_lat: place('office_lat'), office_lng: place('office_lng') });
      if (!d) return;
      const number = (text) => (text === '' ? null : Number(text));
      await saveSettings({ ...d, office_lat: number(d.office_lat), office_lng: number(d.office_lng), geofence_radius_m: Number(d.geofence_radius_m) || 150 });
      toast('Pengaturan perusahaan disimpan.');
      ctx.draw();
    },
  },
});

/** Ringkasan pengaturan lain, supaya tidak perlu membuka satu per satu */
function current(departments) {
  const { annual_leave_quota: quota, leave_min_service_months: months, leave_advance_max: advance, payroll_policy: pay } = app.settings;
  const next = [...app.holidays.values()].find((h) => h.holiday_date > today());
  return [
    ['jam-kerja', 'clock', 'Jam Kerja', groupDays(scheduleOn(today()).days).map(({ label, day }) => `${label} ${span(day.start, day.end)}`).join('. ')],
    ['cuti', 'palm', 'Cuti Tahunan', `${quota} hari setahun setelah ${months} bulan bekerja. ${advance ? `Pinjam cuti paling banyak ${advance} hari.` : 'Pinjam cuti ditutup.'}`],
    ['libur', 'calendar', 'Hari Libur', next ? `Berikutnya ${next.name}, ${dayMonth(next.holiday_date)}.` : 'Libur berikutnya belum diisi.'],
    ['penggajian', 'payroll', 'Penggajian', `Tutup buku ${pay.cutoff_day ? `tanggal ${pay.cutoff_day}` : 'akhir bulan'}. PPh 21 ${pay.tax_method === 'ter' ? 'dihitung otomatis' : 'diisi manual'}.`],
    ['departemen', 'building', 'Departemen', `${departments} departemen terdaftar.`],
    ['cadangan', 'download', 'Cadangan Data', 'Unduh setiap selesai menutup gaji.'],
  ];
}

function adapt(root) {
  const form = $('form', root).elements;
  $('[data-place]', root).hidden = !form.geofence_enabled.checked;
  const map = $('[data-map]', root);
  map.hidden = !form.office_lat.value || !form.office_lng.value;
  map.href = `https://www.google.com/maps?q=${form.office_lat.value},${form.office_lng.value}`;
}
