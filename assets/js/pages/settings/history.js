import { html } from '../../core/dom.js';
import { dateShort, dateTime, monthLong, number } from '../../core/format.js';
import { app } from '../../core/store.js';
import { DEDUCTIONS, INCOME } from '../../domain/payroll.js';
import { EMPLOYMENT, HOLIDAY_KIND, PERIOD_STATUS, POST_CATEGORY, POST_STATUS, ROLE, STATUS } from '../../domain/status.js';
import { listDepartments } from '../../services/employees.js';
import { auditPage } from '../../services/settings.js';
import { optionList } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty, pill } from '../../ui/parts.js';
import { settingsPage } from './layout.js';

const ENTITY = {
  employees: 'Data Kerja', employee_details: 'Data Pribadi', employee_salaries: 'Gaji Tetap', attendance: 'Absensi', payslips: 'Slip Gaji', payroll_periods: 'Periode Gaji',
  leave_quotas: 'Saldo Cuti', leave_types: 'Jenis Cuti', holidays: 'Hari Libur', posts: 'Informasi', work_schedules: 'Jadwal Kerja', work_hours: 'Jam Kerja', company_settings: 'Pengaturan',
};
const ACTION = { insert: ['Ditambah', 'hadir'], update: ['Diubah', 'izin'], delete: ['Dihapus', 'alfa'] };

const LABEL = {
  employee_no: 'ID Karyawan', full_name: 'Nama', email: 'Email', phone: 'Nomor HP', role: 'Peran', department_id: 'Departemen', position: 'Jabatan', employment_type: 'Status Kerja', join_date: 'Tanggal Masuk',
  contract_end_date: 'Akhir Kontrak', status: 'Status', resign_date: 'Tanggal Keluar', leave_quota: 'Jatah Cuti', gender: 'Jenis Kelamin', birth_place: 'Tempat Lahir', birth_date: 'Tanggal Lahir', address: 'Alamat', nik: 'NIK', npwp: 'NPWP',
  ptkp_status: 'Status PTKP', bpjs_health_no: 'No BPJS Kesehatan', bpjs_employment_no: 'No BPJS Ketenagakerjaan', bpjs_health_enrolled: 'Ikut BPJS Kesehatan', bpjs_jht_enrolled: 'Ikut JHT', bpjs_jp_enrolled: 'Ikut Jaminan Pensiun',
  bank_name: 'Bank', bank_account_no: 'Nomor Rekening', bank_account_name: 'Atas Nama', emergency_name: 'Kontak Darurat', emergency_phone: 'Nomor Kontak Darurat',
  basic_salary: 'Gaji Pokok', position_allowance: 'Tunjangan Jabatan', performance: 'Tunjangan Performa', housing: 'Tunjangan Perumahan', meal: 'Uang Makan', attendance_premium: 'Premi Kehadiran', service: 'Tunjangan Service',
  work_date: 'Tanggal', leave_type: 'Jenis Izin', half_day_off: 'Bagian Tidak Masuk', clock_in: 'Jam Masuk', clock_out: 'Jam Pulang', late_minutes: 'Menit Telat', early_leave_minutes: 'Menit Pulang Cepat', work_minutes: 'Menit Kerja', notes: 'Catatan',
  period_month: 'Bulan', start_date: 'Mulai', end_date: 'Selesai', pay_date: 'Tanggal Gajian', year: 'Tahun', quota: 'Hak Cuti', adjustment: 'Penyesuaian', note: 'Catatan', name: 'Nama', holiday_date: 'Tanggal', kind: 'Jenis',
  description: 'Penjelasan', attendance_status: 'Dicatat Sebagai', max_days: 'Paling Lama', count_calendar_days: 'Hari Kalender', uses_quota: 'Potong Saldo Cuti', deduct_salary: 'Potong Gaji', voids_premium: 'Premi Hangus', attachment_required: 'Wajib Lampiran', employee_can_request: 'Bisa Diajukan Karyawan', is_active: 'Aktif',
  company_name: 'Nama Perusahaan', company_address: 'Alamat', timezone: 'Zona Waktu', work_start: 'Jam Masuk', work_end: 'Jam Pulang', lunch_start: 'Istirahat Mulai', lunch_end: 'Istirahat Selesai', water_breaks: 'Water Break', water_break_minutes: 'Lama Water Break', late_tolerance_minutes: 'Toleransi Telat',
  geofence_enabled: 'Wajib Lokasi', office_lat: 'Garis Lintang', office_lng: 'Garis Bujur', geofence_radius_m: 'Jarak Paling Jauh', annual_leave_quota: 'Jatah Cuti Bawaan', leave_min_service_months: 'Masa Kerja Minimal Cuti', leave_advance_max: 'Batas Pinjam Cuti', is_off: 'Kantor Libur', manager_can_approve: 'Atasan Boleh Menyetujui', auto_mark_absent: 'Alfa Otomatis',
  cutoff_day: 'Tutup Buku', overtime_base: 'Dasar Upah Sejam', overtime_divisor: 'Pembagi Upah Sejam', overtime_holiday: 'Lembur Hari Libur', overtime_meal_amount: 'Uang Makan Lembur', overtime_meal_hours: 'Kelipatan Jam Uang Makan', premium_void_absent: 'Alfa Menggugurkan Premi', premium_void_late: 'Telat Menggugurkan Premi',
  absence_deduction: 'Alfa Memotong Gaji', daily_divisor: 'Pembagi Upah Sehari', late_deduction: 'Potongan Telat', late_deduction_amount: 'Besar Potongan Telat', bpjs_health_rate: 'BPJS Kesehatan Karyawan (%)', bpjs_health_company: 'BPJS Kesehatan Perusahaan (%)', bpjs_health_cap: 'Batas Upah BPJS Kesehatan',
  bpjs_jht_rate: 'JHT Karyawan (%)', bpjs_jht_company: 'JHT Perusahaan (%)', bpjs_jp_rate: 'JP Karyawan (%)', bpjs_jp_company: 'JP Perusahaan (%)', bpjs_jp_cap: 'Batas Upah JP', bpjs_jkk_company: 'JKK (%)', bpjs_jkm_company: 'JKM (%)', tax_method: 'Cara Hitung PPh 21',
  title: 'Judul', category: 'Kategori', pinned: 'Disematkan', comments_open: 'Boleh Dikomentari', decision_note: 'Catatan HR',
  ...Object.fromEntries([...INCOME, ...DEDUCTIONS].map((c) => [c.key, c.label])),
};
const WORDS = {
  role: ROLE, employment_type: EMPLOYMENT, kind: HOLIDAY_KIND, attendance_status: Object.fromEntries(Object.entries(STATUS).map(([k, s]) => [k, s.label])),
  status: { ...Object.fromEntries(Object.entries(STATUS).map(([k, s]) => [k, s.label])), ...Object.fromEntries(Object.entries(PERIOD_STATUS).map(([k, s]) => [k, s.label])), ...Object.fromEntries(Object.entries(POST_STATUS).map(([k, s]) => [k, s.label])), active: 'Aktif', inactive: 'Nonaktif' },
  category: POST_CATEGORY,
  overtime_base: { basic: 'Gaji Pokok', basic_fixed: 'Gaji Pokok + Tunjangan Jabatan' }, overtime_holiday: { flat: 'Semua Jam 2 Kali', tiered: 'Berjenjang' }, late_deduction: { none: 'Tidak Ada', per_minute: 'Per Menit', per_event: 'Per Kejadian' }, tax_method: { ter: 'Otomatis', manual: 'Manual' },
};
// Kolom teknis yang tidak perlu dibaca HR
const SKIP = new Set(['request_id', 'source', 'is_workday', 'finalized_at', 'finalized_by', 'paid_at', 'auto_mark_since', 'sort_order', 'code', 'clock_in_lat', 'clock_in_lng', 'clock_out_lat', 'clock_out_lng', 'clock_in_distance', 'clock_out_distance']);
const PLAIN = new Set(['year', 'nik', 'npwp', 'office_lat', 'office_lng']);

export default settingsPage('riwayat', {
  async load({ query }) {
    const page = Number(query.halaman) || 1;
    const [result, departments] = await Promise.all([auditPage({ entity: query.bagian, search: query.cari, page }), listDepartments()]);
    return { ...result, page, departments: new Map(departments.map((d) => [d.id, d.name])) };
  },

  view: ({ rows, more, page, departments }, { query }) => html`
    <div class="section-head"><h2>Riwayat Perubahan</h2></div>
    <p class="muted" style="margin-bottom:1.6rem">Mencatat siapa mengubah apa. Riwayat ini tidak bisa diubah atau dihapus dari aplikasi.</p>
    <div class="filters"><div class="input-wrap">${icon('search')}<input class="input input-sm" type="search" value="${query.cari}" placeholder="Cari Nama Lalu Enter" aria-label="Cari Nama" data-change="cari"></div>
      <select class="input input-sm" aria-label="Bagian" data-change="bagian">${optionList([['', 'Semua Bagian'], ...Object.entries(ENTITY)], query.bagian)}</select></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table table-cards table-top"><thead><tr><th>Waktu</th><th>Data</th><th>Perubahan</th><th>Oleh</th><th>Tindakan</th></tr></thead><tbody>${rows.map((r) => entry(r, departments))}</tbody></table></div>
      ${(more || page > 1) && html`<div class="pager"><span>Halaman ${page}</span><div><button class="btn btn-quiet btn-sm" data-do="halaman" data-value="${page - 1}" ${page === 1 && 'disabled'}>Lebih Baru</button><button class="btn btn-quiet btn-sm" data-do="halaman" data-value="${page + 1}" ${!more && 'disabled'}>Lebih Lama</button></div></div>`}`
      : empty('Belum Ada Perubahan', 'Perubahan data karyawan, gaji, absensi manual, dan pengaturan akan tercatat di sini.', { name: 'history' })}`,

  actions: {
    cari: (el, ctx) => ctx.setQuery({ cari: el.value.trim(), halaman: '' }),
    bagian: (el, ctx) => ctx.setQuery({ bagian: el.value, halaman: '' }),
    halaman: (el, ctx) => ctx.setQuery({ halaman: el.dataset.value }),
  },
});

function entry(r, departments) {
  const [word, tone] = ACTION[r.action];
  // Data baru dan data yang dihapus cukup disebut namanya; rincian ditampilkan untuk perubahan dan catatan HR
  const brief = r.action === 'delete' || (r.action === 'insert' && r.entity === 'employees');
  const changes = brief ? [] : Object.entries(r.changes).flatMap(([key, [before, after]]) => expand(key, before, after)).filter(([key, , after]) => !SKIP.has(key) && (r.action === 'update' || (after != null && after !== '' && after !== false)));
  const show = (key, value) => text(key, value, departments);
  const label = r.label.replace(/\d{4}-\d\d-\d\d/g, (d) => (r.entity === 'payroll_periods' ? monthLong(d) : dateShort(d)));
  return html`<tr><td class="nowrap muted wide">${dateTime(r.created_at)}</td><td class="lead"><b>${ENTITY[r.entity] ?? r.entity}</b><small>${label}</small></td>
    <td class="wide changes">${changes.map(([key, before, after]) => html`<small>${LABEL[key] ?? key}: ${r.action === 'update' ? html`${show(key, before)} menjadi <b>${show(key, after)}</b>` : show(key, after)}</small>`)}</td>
    <td class="wide">${r.actor_name}</td><td class="up">${pill(word, tone)}</td></tr>`;
}

/** Kebijakan payroll dan perubahan slip disimpan sebagai objek; urai supaya hanya bagian yang berubah yang tampil */
function expand(key, before, after) {
  if (key === 'overrides') {
    const flat = (o) => ({ ...o?.income, ...o?.deductions, ...(o?.note ? { note: o.note } : {}) });
    return difference(flat(before), flat(after));
  }
  if (key === 'payroll_policy') return difference(before ?? {}, after ?? {});
  return [[key, before, after]];
}
const difference = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => [k, a[k], b[k]]);

function text(key, value, departments) {
  if (value == null || value === '') return 'kosong';
  if (value === true) return 'Ya';
  if (value === false) return 'Tidak';
  if (WORDS[key]?.[value]) return WORDS[key][value];
  if (key === 'department_id') return departments.get(value) ?? 'departemen yang sudah dihapus';
  if (key === 'leave_type') return app.leaveTypes.get(value)?.name ?? value;
  if (key === 'period_month') return monthLong(value);
  if (Array.isArray(value)) return value.map((v) => String(v).replace(/^(\d\d):(\d\d):00$/, '$1.$2')).join(', ');
  if (PLAIN.has(key)) return value;
  if (typeof value === 'number') return Number.isInteger(value) ? number(value) : String(value).replace('.', ',');
  if (/^\d{4}-\d\d-\d\dT/.test(value)) return dateTime(value);
  if (/^\d{4}-\d\d-\d\d$/.test(value)) return dateShort(value);
  return String(value).replace(/^(\d\d):(\d\d):00$/, '$1.$2');
}
