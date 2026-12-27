import { html } from '../../core/dom.js';
import { app } from '../../core/store.js';
import { STATUS } from '../../domain/status.js';
import { deleteLeaveType, saveLeaveType, saveSettings } from '../../services/settings.js';
import { confirmDialog } from '../../ui/dialog.js';
import { field, section, select, toggle, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { pill } from '../../ui/parts.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const KINDS = Object.entries(STATUS).filter(([key]) => key !== 'hadir' && key !== 'alfa').map(([key, s]) => [key, s.label]);
const EFFECTS = [
  ['uses_quota', 'Potong Saldo Cuti', 'Memotong Saldo Cuti Tahunan'],
  ['deduct_salary', 'Potong Gaji', 'Memotong Gaji Sesuai Jumlah Hari'],
  ['voids_premium', 'Premi Hangus', 'Menggugurkan Premi Kehadiran'],
  ['attachment_required', 'Wajib Lampiran', 'Lampiran Wajib Diisi'],
];
const BLANK = { name: '', description: '', attendance_status: 'cuti_khusus', max_days: null, employee_can_request: true, is_active: true };

export default settingsPage('cuti', {
  load: ({ query }) => ({ type: query.jenis === 'baru' ? BLANK : app.leaveTypes.get(query.jenis) }),
  view: ({ type }) => (type ? editor(type) : overview()),

  actions: {
    async aturan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      await saveSettings({ annual_leave_quota: Number(d.annual_leave_quota), leave_min_service_months: Number(d.leave_min_service_months), leave_advance_max: Number(d.leave_advance_max), manager_can_approve: d.manager_can_approve });
      toast('Aturan cuti disimpan.');
      ctx.draw();
    },
    async simpan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      const old = ctx.data.type;
      const code = old.code ?? d.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
      if (!old.code && app.leaveTypes.has(code)) {
        toast('Jenis dengan nama itu sudah ada.', { error: true });
        return;
      }
      const order = old.sort_order ?? Math.max(...[...app.leaveTypes.values()].map((t) => t.sort_order)) + 10;
      await saveLeaveType({ ...d, code, max_days: d.max_days ? Number(d.max_days) : null, sort_order: order });
      toast(`${d.name} disimpan.`);
      ctx.go('/pengaturan/cuti');
    },
    async hapus(el, ctx) {
      const { type } = ctx.data;
      if (!await confirmDialog({ title: `Hapus ${type.name}?`, body: 'Jenis yang sudah pernah dipakai tidak bisa dihapus. Matikan saja tombol Aktif supaya tidak muncul lagi.', yes: 'Hapus', danger: true })) return;
      await deleteLeaveType(type.code);
      toast('Jenis dihapus.');
      ctx.go('/pengaturan/cuti');
    },
  },
});

function overview() {
  const s = app.settings;
  const types = [...app.leaveTypes.values()];
  return html`
    <div class="columns is-roomy"><form data-do="aturan" novalidate>${section('Aturan Cuti Tahunan', 'Jatah tiap orang bisa diatur berbeda di halaman karyawannya.', html`<div class="grid">
      ${field({ name: 'annual_leave_quota', type: 'number', label: 'Jatah Bawaan Karyawan Baru', value: s.annual_leave_quota, min: 0, max: 60, suffix: 'hari setahun', span: 6, required: true })}
      ${field({ name: 'leave_min_service_months', type: 'number', label: 'Boleh Diambil Setelah', value: s.leave_min_service_months, min: 0, max: 60, suffix: 'bulan bekerja', span: 6, required: true })}
      ${field({ name: 'leave_advance_max', type: 'number', label: 'Batas Pinjam Cuti', value: s.leave_advance_max, min: 0, max: 60, suffix: 'hari', span: 6, required: true, help: 'Untuk karyawan yang masa kerjanya belum cukup. Pinjam cuti selalu diputuskan HR, dan harinya dipotong dari jatah saat hak cutinya mulai. Isi 0 untuk menutup pinjam cuti.' })}</div>
      <div style="margin-top:1.2rem">${toggle({ name: 'manager_can_approve', label: 'Atasan Boleh Menyetujui Pengajuan', checked: s.manager_can_approve, help: 'Atasan menyetujui pengajuan karyawan di departemennya. Bila dimatikan, hanya HR yang bisa memutuskan.' })}</div>
      <p style="margin-top:1.8rem"><button class="btn btn-quiet">Simpan Aturan</button></p>
      <p class="hint" style="margin-top:1.8rem">Cuti bersama yang memotong saldo diatur per tanggal di <a class="link" href="#/pengaturan/libur">Hari Libur Dan Cuti Bersama</a>.</p>`)}</form>
    <section class="section"><div class="section-head"><h2>Jenis Cuti Dan Izin</h2><a class="btn btn-quiet btn-sm" href="#/pengaturan/cuti?jenis=baru">${icon('plus')}Tambah Jenis</a></div>
      <div class="list">${types.map((t) => html`<a class="row is-tagged" href="#/pengaturan/cuti?jenis=${t.code}"><span class="row-main"><b>${t.name}</b><small>${t.description}${!t.employee_can_request && ' Hanya diisi HR.'}</small></span>
        <span class="row-tags">${EFFECTS.filter(([key]) => t[key]).map(([, label]) => pill(label))}${!t.is_active && pill('Nonaktif', 'alfa')}</span>${icon('right')}</a>`)}</div></section></div>`;
}

const editor = (t) => html`<form data-do="simpan" novalidate>
  <a class="crumb" href="#/pengaturan/cuti">${icon('back', 'icon-sm')}Cuti Dan Izin</a>
  <div class="section-head"><h2>${t.code ? t.name : 'Jenis Baru'}</h2>${t.code && html`<button type="button" class="btn btn-danger btn-sm" data-do="hapus">${icon('trash')}Hapus</button>`}</div>
  <div class="columns is-roomy" style="margin-top:1.8rem"><div class="grid">
    ${field({ name: 'name', label: 'Nama', value: t.name, required: true, maxlength: 60, span: 6 })}
    ${select({ name: 'attendance_status', label: 'Dicatat Di Absensi Sebagai', value: t.attendance_status, options: KINDS, span: 6 })}
    ${field({ name: 'description', label: 'Penjelasan Untuk Karyawan', value: t.description, maxlength: 160 })}
    ${field({ name: 'max_days', type: 'number', label: 'Paling Lama', value: t.max_days, optional: true, min: 1, max: 400, suffix: 'hari per pengajuan', span: 6 })}</div>
  <div>
    ${toggle({ name: 'count_calendar_days', label: 'Hitung Hari Kalender', checked: t.count_calendar_days, help: 'Akhir pekan dan hari libur ikut dihitung, misalnya cuti melahirkan. Bila dimatikan, hanya hari kerja yang dihitung.' })}
    ${EFFECTS.map(([name, , label]) => toggle({ name, label, checked: t[name] }))}
    ${toggle({ name: 'employee_can_request', label: 'Bisa Diajukan Sendiri Oleh Karyawan', checked: t.employee_can_request })}
    ${toggle({ name: 'is_active', label: 'Aktif', checked: t.is_active })}</div></div>
  <div class="form-foot"><a class="btn btn-quiet" href="#/pengaturan/cuti">Batal</a><button class="btn">Simpan Jenis</button></div></form>`;
