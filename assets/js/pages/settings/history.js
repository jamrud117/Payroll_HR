import { html } from '../../core/dom.js';
import { dateShort, dateTime, monthLong, number } from '../../core/format.js';
import { app } from '../../core/store.js';
import { tiersText } from '../../domain/overtime.js';
import { OFFICIAL, TAX_POLICIES } from '../../domain/rules.js';
import { WEEKDAY } from '../../domain/day-plan.js';
import { DAY_EFFECT, EMPLOYMENT, HOLIDAY_KIND, PERIOD_STATUS, POST_CATEGORY, POST_STATUS, ROLE, SHORTFALL, STATUS } from '../../domain/status.js';
import { LEVELS } from '../../domain/units.js';
import { flowDirectory, kindText, stepsText } from '../../services/flows.js';
import { listRules } from '../../services/rules.js';
import { auditPage } from '../../services/settings.js';
import { optionList } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty, pill } from '../../ui/parts.js';
import { settingsPage } from './layout.js';
import { explain } from './rules/components.js';

const ENTITY = {
  employees: 'Data Kerja', employee_details: 'Data Pribadi', employee_salaries: 'Gaji', employee_documents: 'Dokumen Karyawan', attendance: 'Absensi', payslips: 'Slip Gaji', payroll_periods: 'Periode Gaji',
  leave_quotas: 'Saldo Cuti', leave_types: 'Jenis Cuti', holidays: 'Hari Libur', posts: 'Informasi', work_schedules: 'Jadwal Kerja', work_hours: 'Jam Kerja', company_settings: 'Pengaturan', payroll_rules: 'Aturan Penggajian', approval_flows: 'Template Persetujuan', departments: 'Struktur Organisasi', day_plans: 'Pengaturan Libur',
};
const ACTION = { insert: ['Ditambah', 'hadir'], update: ['Diubah', 'izin'], delete: ['Dihapus', 'alfa'] };

const LABEL = {
  ...Object.fromEntries(OFFICIAL.components.map((c) => [c.key, c.label])),
  employee_no: 'ID Karyawan', full_name: 'Nama', email: 'Email', phone: 'Nomor HP', role: 'Peran', department_id: 'Unit', parent_id: 'Di Dalam', level: 'Tingkat', position: 'Jabatan', employment_type: 'Status Kerja', join_date: 'Tanggal Masuk',
  contract_end_date: 'Akhir Kontrak', status: 'Status', resign_date: 'Tanggal Keluar', leave_quota: 'Jatah Cuti', gender: 'Jenis Kelamin', birth_place: 'Tempat Lahir', birth_date: 'Tanggal Lahir', address: 'Alamat', nik: 'NIK', npwp: 'NPWP',
  ptkp_status: 'Status PTKP', bpjs_health_no: 'No BPJS Kesehatan', bpjs_employment_no: 'No BPJS Ketenagakerjaan', bpjs_health_enrolled: 'Ikut BPJS Kesehatan', bpjs_jht_enrolled: 'Ikut JHT', bpjs_jp_enrolled: 'Ikut Jaminan Pensiun',
  bank_name: 'Bank', bank_account_no: 'Nomor Rekening', bank_account_name: 'Atas Nama', emergency_name: 'Kontak Darurat', emergency_phone: 'Nomor Kontak Darurat',
  basic_salary: 'Gaji Pokok', position_allowance: 'Tunjangan Jabatan', performance: 'Tunjangan Performa', housing: 'Tunjangan Perumahan', meal: 'Uang Makan', attendance_premium: 'Premi Kehadiran', service: 'Tunjangan Service',
  work_date: 'Tanggal', leave_type: 'Jenis Izin', half_day_off: 'Bagian Tidak Masuk', clock_in: 'Jam Masuk', clock_out: 'Jam Pulang', late_minutes: 'Menit Telat', early_leave_minutes: 'Menit Pulang Cepat', work_minutes: 'Menit Kerja', notes: 'Catatan',
  period_month: 'Bulan', start_date: 'Mulai', end_date: 'Selesai', pay_date: 'Tanggal Gajian', year: 'Tahun', quota: 'Hak Cuti', adjustment: 'Penyesuaian', note: 'Catatan', name: 'Nama', holiday_date: 'Tanggal', kind: 'Jenis',
  description: 'Penjelasan', attendance_status: 'Dicatat Sebagai', max_days: 'Paling Lama', count_calendar_days: 'Hari Kalender', uses_quota: 'Potong Saldo Cuti', deduct_salary: 'Potong Gaji', voids_premium: 'Premi Hangus', attachment_required: 'Wajib Lampiran', employee_can_request: 'Bisa Diajukan Karyawan', is_active: 'Aktif',
  company_name: 'Nama Perusahaan', company_address: 'Alamat', timezone: 'Zona Waktu', work_start: 'Jam Masuk', work_end: 'Jam Pulang', lunch_start: 'Istirahat Mulai', lunch_end: 'Istirahat Selesai', water_breaks: 'Water Break', water_break_minutes: 'Lama Water Break', late_tolerance_minutes: 'Toleransi Telat',
  geofence_enabled: 'Wajib Lokasi', office_lat: 'Garis Lintang', office_lng: 'Garis Bujur', geofence_radius_m: 'Jarak Paling Jauh', annual_leave_quota: 'Jatah Cuti Bawaan', leave_min_service_months: 'Masa Kerja Minimal Cuti', leave_advance_max: 'Batas Pinjam Cuti', is_off: 'Kantor Libur', auto_mark_absent: 'Alfa Otomatis',
  title: 'Judul', category: 'Kategori', pinned: 'Disematkan', pinned_until: 'Batas Sematan', comments_open: 'Boleh Dikomentari', decision_note: 'Catatan HR',
  app_name: 'Nama Aplikasi', logo_path: 'Logo', is_super: 'Super Admin', kinds: 'Jenis Pengajuan', scope: 'Berlaku Untuk', targets: 'Sasaran', steps: 'Tahap Persetujuan',
  effect: 'Diliburkan Sebagai', shortfall: 'Bila Saldo Tidak Cukup', weekdays: 'Hanya Hari',
};
// Aturan penggajian: letak nilainya di rules.js dan sebutannya
const RULE = {
  'wage.minimum': 'Upah Minimum', 'wage.label': 'Sebutan Upah Minimum', 'wage.basic_share': 'Bagian Gaji Pokok (%)', 'wage.deduction_cap': 'Potongan Paling Banyak (%)',
  'overtime.base': 'Dasar Upah Lembur', 'overtime.divisor': 'Pembagi Upah Sejam', 'overtime.floor': 'Dasar Lembur Paling Sedikit (%)', 'overtime.step': 'Pembulatan Lembur (Menit)',
  'overtime.workday': 'Pengali Hari Kerja', 'overtime.holiday5': 'Pengali Hari Libur, 5 Hari Kerja', 'overtime.holiday6': 'Pengali Hari Libur, 6 Hari Kerja', 'overtime.holiday6_short': 'Pengali Libur Di Hari Terpendek',
  'overtime.max_day': 'Batas Lembur Sehari', 'overtime.max_week': 'Batas Lembur Seminggu', 'overtime.limit': 'Bila Lembur Melewati Batas', 'overtime.meal_amount': 'Uang Makan Lembur', 'overtime.meal_hours': 'Kelipatan Jam Uang Makan',
  'attendance.absence': 'Alfa Memotong Gaji', 'attendance.divisor': 'Pembagi Upah Sehari', 'attendance.late': 'Potongan Telat', 'attendance.late_amount': 'Besar Potongan Telat',
  'bpjs.health': 'BPJS Kesehatan Karyawan (%)', 'bpjs.health_company': 'BPJS Kesehatan Perusahaan (%)', 'bpjs.health_cap': 'Batas Upah BPJS Kesehatan', 'bpjs.health_floor': 'BPJS Kesehatan Dari Upah Minimum',
  'bpjs.jht': 'JHT Karyawan (%)', 'bpjs.jht_company': 'JHT Perusahaan (%)', 'bpjs.jp': 'JP Karyawan (%)', 'bpjs.jp_company': 'JP Perusahaan (%)', 'bpjs.jp_cap': 'Batas Upah JP', 'bpjs.jkk_company': 'JKK (%)', 'bpjs.jkm_company': 'JKM (%)',
  'thr.from_months': 'THR Berhak Setelah (Bulan)', 'thr.full_months': 'THR Penuh Setelah (Bulan)', 'tax.method': 'Hitungan PPh 21', 'tax.bearer': 'Pajak Ditanggung', 'tax.policy': 'Kebijakan Pajak',
  'slip.calendar': 'Kalender Di Slip', 'slip.employer': 'Iuran Perusahaan Di Slip', 'slip.note': 'Kalimat Di Kaki Slip',
};
const WORDS = {
  role: ROLE, employment_type: EMPLOYMENT, kind: HOLIDAY_KIND, attendance_status: Object.fromEntries(Object.entries(STATUS).map(([k, s]) => [k, s.label])),
  status: { ...Object.fromEntries(Object.entries(STATUS).map(([k, s]) => [k, s.label])), ...Object.fromEntries(Object.entries(PERIOD_STATUS).map(([k, s]) => [k, s.label])), ...Object.fromEntries(Object.entries(POST_STATUS).map(([k, s]) => [k, s.label])), active: 'Aktif', inactive: 'Nonaktif' },
  category: POST_CATEGORY, scope: { all: 'Semua Karyawan', department: 'Unit', unit: 'Unit', role: 'Peran', employee: 'Karyawan' },
  level: LEVELS, effect: Object.fromEntries(Object.entries(DAY_EFFECT).map(([k, e]) => [k, e.label])), shortfall: SHORTFALL,
  'overtime.base': { fixed: 'Gaji Pokok Dan Tunjangan Tetap', basic: 'Gaji Pokok Saja' }, 'overtime.limit': { off: 'Jangan Dibatasi', warn: 'Ingatkan', block: 'Tolak' }, 'attendance.late': { none: 'Tidak Ada', per_minute: 'Per Menit', per_event: 'Per Kejadian' },
  'tax.method': { auto: 'Otomatis', manual: 'Diisi HR' }, 'tax.bearer': { employee: 'Karyawan', company: 'Perusahaan' }, 'tax.policy': Object.fromEntries(TAX_POLICIES.map((p) => [p.id, p.name])),
};
// Kolom teknis yang tidak perlu dibaca HR
const SKIP = new Set(['request_id', 'source', 'is_workday', 'finalized_at', 'finalized_by', 'paid_at', 'auto_mark_since', 'sort_order', 'code', 'clock_in_lat', 'clock_in_lng', 'clock_out_lat', 'clock_out_lng', 'clock_in_distance', 'clock_out_distance', 'icon_path', 'logo_wide', 'payroll_policy']); // payroll_policy: aturan gaji sebelum versi 3
const PLAIN = new Set(['year', 'nik', 'npwp', 'office_lat', 'office_lng']);

export default settingsPage('riwayat', {
  tables: [],

  async load({ query }) {
    const page = Number(query.halaman) || 1;
    const [result, { nameOf }, versions] = await Promise.all([auditPage({ entity: query.bagian, search: query.cari, page }), flowDirectory(), listRules()]);
    // Komponen gaji buatan sendiri punya nama sendiri juga
    const components = new Map(versions.flatMap((v) => v.rules.components).map((c) => [c.key, c.label]));
    return { ...result, page, nameOf, components };
  },

  view: ({ rows, more, page, nameOf, components }, { query }) => html`
    <div class="section-head"><h2>Riwayat Perubahan</h2></div>
    <p class="muted" style="margin-bottom:1.6rem">Mencatat siapa mengubah apa. Riwayat ini tidak bisa diubah atau dihapus dari aplikasi.</p>
    <div class="filters"><div class="input-wrap">${icon('search')}<input class="input input-sm" type="search" value="${query.cari}" placeholder="Cari Nama Lalu Enter" aria-label="Cari Nama" data-change="cari"></div>
      <select class="input input-sm" aria-label="Bagian" data-change="bagian">${optionList([['', 'Semua Bagian'], ...Object.entries(ENTITY)], query.bagian)}</select></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table table-cards table-top"><thead><tr><th>Waktu</th><th>Data</th><th>Perubahan</th><th>Oleh</th><th>Tindakan</th></tr></thead><tbody>${rows.map((r) => entry(r, nameOf, components))}</tbody></table></div>
      ${(more || page > 1) && html`<div class="pager"><span>Halaman ${page}</span><div><button class="btn btn-quiet btn-sm" data-do="halaman" data-value="${page - 1}" ${page === 1 && 'disabled'}>Lebih Baru</button><button class="btn btn-quiet btn-sm" data-do="halaman" data-value="${page + 1}" ${!more && 'disabled'}>Lebih Lama</button></div></div>`}`
      : empty('Belum Ada Perubahan', 'Perubahan data karyawan, gaji, absensi manual, dan pengaturan akan tercatat di sini.', { name: 'history' })}`,

  actions: {
    cari: (el, ctx) => ctx.setQuery({ cari: el.value.trim(), halaman: '' }),
    bagian: (el, ctx) => ctx.setQuery({ bagian: el.value, halaman: '' }),
    halaman: (el, ctx) => ctx.setQuery({ halaman: el.dataset.value }),
  },
});

function entry(r, nameOf, components) {
  const [word, tone] = ACTION[r.action];
  // Data baru dan data yang dihapus cukup disebut namanya; rincian ditampilkan untuk perubahan dan catatan HR
  const brief = r.action === 'delete' || (r.action === 'insert' && ['employees', 'payroll_rules'].includes(r.entity));
  const changes = brief ? [] : Object.entries(r.changes).flatMap(([key, [before, after]]) => expand(key, before, after)).filter(([key, , after]) => !SKIP.has(key) && (r.action === 'update' || (after != null && after !== '' && after !== false)));
  const show = (key, value) => text(key, value, nameOf);
  const nameIt = (key) => RULE[key] ?? LABEL[key] ?? components.get(key) ?? key.replace(/^components\./, 'Komponen ').replace(/^tax\.custom\./, 'Kebijakan ');
  const label = r.label.replace(/\d{4}-\d\d-\d\d/g, (d) => (['payroll_periods', 'payroll_rules'].includes(r.entity) ? monthLong(d) : dateShort(d)));
  return html`<tr><td class="nowrap muted wide">${dateTime(r.created_at)}</td><td class="lead"><b>${ENTITY[r.entity] ?? r.entity}</b><small>${label}</small></td>
    <td class="wide changes">${changes.map(([key, before, after]) => html`<small>${nameIt(key)}: ${r.action === 'update' ? html`${show(key, before)} menjadi <b>${show(key, after)}</b>` : show(key, after)}</small>`)}</td>
    <td class="wide">${r.actor_name}</td><td class="up">${pill(word, tone)}</td></tr>`;
}

/** Aturan gaji dan perubahan slip disimpan sebagai objek; urai supaya hanya bagian yang berubah yang tampil */
function expand(key, before, after) {
  if (key === 'overrides') {
    const flat = (o) => ({ ...o?.income, ...o?.deductions, ...(o?.note ? { note: o.note } : {}) });
    return difference(flat(before), flat(after));
  }
  if (key === 'extra') return difference(before ?? {}, after ?? {});
  if (key === 'rules') return difference(flatRules(before), flatRules(after));
  return [[key, before, after]];
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const difference = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k])).map((k) => [k, a[k], b[k]]);

/** Aturan bertingkat menjadi satu tingkat: { 'bpjs.health': 1, 'components.Meal Allow.': 'Nilai sehari dikali hari hadir' } */
function flatRules(rules) {
  if (!rules) return {};
  const flat = {};
  const walk = (value, path) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.entries(value).forEach(([k, v]) => walk(v, path ? `${path}.${k}` : k));
    else flat[path] = value;
  };
  const { components = [], tax: { custom = [], ...tax } = {}, ...rest } = rules;
  walk({ ...rest, tax }, '');
  for (const c of components) flat[`components.${c.label}`] = c.active ? explain(c) : 'Tidak dipakai';
  for (const p of custom) flat[`tax.custom.${p.name}`] = JSON.stringify(p);
  return flat;
}

function text(key, value, nameOf) {
  if (value == null || value === '') return 'kosong';
  if (value === true) return 'Ya';
  if (value === false) return 'Tidak';
  if (WORDS[key]?.[value]) return WORDS[key][value];
  if (key === 'department_id' || key === 'parent_id') return nameOf.get(value) ?? 'unit yang sudah dihapus';
  if (key === 'weekdays') return value.map((d) => WEEKDAY[d - 1]).join(', ') || 'setiap hari';
  if (key === 'logo_path') return 'logo perusahaan';
  if (key === 'kinds') return kindText(value);
  if (key === 'steps') return stepsText(value, nameOf);
  if (key === 'targets') return value.map((v) => nameOf.get(v) ?? v).join(', ') || 'kosong';
  if (key.startsWith('tax.custom.')) return 'isi kebijakan';
  if (Array.isArray(value?.[0])) return tiersText(value);
  if (key === 'leave_type') return app.leaveTypes.get(value)?.name ?? value;
  if (key === 'period_month') return monthLong(value);
  if (Array.isArray(value)) return value.map((v) => String(v).replace(/^(\d\d):(\d\d):00$/, '$1.$2')).join(', ');
  if (PLAIN.has(key)) return value;
  if (typeof value === 'number') return Number.isInteger(value) ? number(value) : String(value).replace('.', ',');
  if (/^\d{4}-\d\d-\d\dT/.test(value)) return dateTime(value);
  if (/^\d{4}-\d\d-\d\d$/.test(value)) return dateShort(value);
  return String(value).replace(/^(\d\d):(\d\d):00$/, '$1.$2');
}
