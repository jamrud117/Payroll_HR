// Isi setiap berkas Excel yang bisa diunduh

import { db, fetchAll } from '../core/api.js';
import { now, today } from '../core/clock.js';
import { weekday } from '../core/date.js';
import { clockText, dateRange, dateShort, monthLong, timeOf } from '../core/format.js';
import { app, isWorkday } from '../core/store.js';
import { DEDUCTIONS, INCOME } from '../domain/payroll.js';
import { EMPLOYMENT, REQUEST_STATUS, STATUS } from '../domain/status.js';
import { downloadXlsx } from './xlsx.js';

const col = (header, width = 14, type = 'text', extra = {}) => ({ header, width, type, ...extra });
const file = (name) => `${name.replace(/[^\p{L}\p{N} ._-]/gu, '')}.xlsx`;
const DAY = ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export function exportAttendance({ month, people, dates }) {
  const totals = [['Hadir', (s) => s.hadir + s.setengah_hari], ['Telat', (s) => s.late_count], ['Menit Telat', (s) => s.late_minutes], ['Izin', (s) => s.izin], ['Sakit', (s) => s.sakit],
    ['Cuti', (s) => s.cuti + s.cuti_khusus + s.cuti_pengganti], ['Dinas/ Training', (s) => s.dinas + s.training], ['Alfa', (s) => s.alfa], ['Tanpa Catatan', (s) => s.missing_days], ['Jam Kerja', (s) => Math.round(s.work_minutes / 6) / 10]];
  return downloadXlsx(file(`Rekap Absensi ${monthLong(month)}`), [{
    name: 'Rekap',
    title: `Rekap Absensi ${monthLong(month)}`,
    note: 'H Hadir (oranye: telat), ½ Setengah Hari, I Izin, S Sakit, C Cuti Tahunan, K Cuti Khusus, P Cuti Pengganti, D Dinas, T Training, A Alfa',
    freeze: 2,
    columns: [col('ID', 11), col('Nama', 26), col('Departemen', 18), ...dates.map((d) => col(`${DAY[weekday(d)]}\n${+d.slice(8)}`, 5, 'center')), ...totals.map(([label]) => col(label, 10, 'number'))],
    rows: people.map((p) => [p.employee_no, p.full_name, p.department, ...dates.map((d) => {
      const day = p.days[d];
      if (!day) return isWorkday(d) ? '' : { value: '', tone: 'off' };
      return { value: STATUS[day[0]].letter, tone: day[1] > 0 ? 'telat' : STATUS[day[0]].tone };
    }), ...totals.map(([, get]) => get(p.total))]),
  }]);
}

export function exportOvertime({ month, rows }) {
  return downloadXlsx(file(`Lembur ${monthLong(month)}`), [{
    name: 'Lembur',
    title: `Lembur ${monthLong(month)}`,
    totals: true,
    columns: [col('Tanggal', 12, 'date'), col('ID', 11), col('Nama', 26), col('Departemen', 18), col('Mulai', 9, 'center'), col('Selesai', 9, 'center'), col('Jam', 8, 'decimal', { total: true }), col('Jenis Hari', 13), col('Nilai Lembur', 15, 'money'), col('Status', 12), col('Pekerjaan', 40)],
    rows: rows.map((r) => [r.work_date, r.employee.employee_no, r.employee.full_name, r.department, clockText(r.start_time), clockText(r.end_time), +r.hours, r.day_type === 'holiday' ? 'Hari Libur' : 'Hari Kerja', Math.round(r.value ?? 0), REQUEST_STATUS[r.status].label, r.reason]),
  }]);
}

/** Kolom berkas karyawan, dipakai untuk ekspor, templat, dan impor */
export const EMPLOYEE_COLUMNS = [
  { key: 'employee_no', header: 'ID Karyawan', width: 13, required: true },
  { key: 'full_name', header: 'Nama Lengkap', width: 28, required: true },
  { key: 'email', header: 'Email', width: 28 },
  { key: 'phone', header: 'No HP', width: 16 },
  { key: 'department', header: 'Departemen', width: 18 },
  { key: 'position', header: 'Jabatan', width: 20 },
  { key: 'employment_type', header: 'Status Kerja', width: 13, options: EMPLOYMENT },
  { key: 'join_date', header: 'Tanggal Masuk', width: 14, type: 'date' },
  { key: 'contract_end_date', header: 'Akhir Kontrak', width: 14, type: 'date' },
  { key: 'leave_quota', header: 'Jatah Cuti', width: 10, type: 'number' },
  { key: 'gender', header: 'L/P', width: 6, group: 'details', options: { L: 'L', P: 'P' } },
  { key: 'birth_place', header: 'Tempat Lahir', width: 16, group: 'details' },
  { key: 'birth_date', header: 'Tanggal Lahir', width: 14, type: 'date', group: 'details' },
  { key: 'address', header: 'Alamat', width: 34, group: 'details' },
  { key: 'nik', header: 'NIK', width: 20, group: 'details' },
  { key: 'npwp', header: 'NPWP', width: 20, group: 'details' },
  { key: 'ptkp_status', header: 'Status PTKP', width: 12, group: 'details' },
  { key: 'bpjs_health_no', header: 'No BPJS Kesehatan', width: 19, group: 'details' },
  { key: 'bpjs_employment_no', header: 'No BPJS Ketenagakerjaan', width: 23, group: 'details' },
  { key: 'bank_name', header: 'Bank', width: 12, group: 'details' },
  { key: 'bank_account_no', header: 'No Rekening', width: 18, group: 'details' },
  { key: 'bank_account_name', header: 'Atas Nama', width: 24, group: 'details' },
  { key: 'basic_salary', header: 'Gaji Pokok', width: 14, type: 'money', group: 'salary' },
  { key: 'position_allowance', header: 'Tunjangan Jabatan', width: 14, type: 'money', group: 'salary' },
  { key: 'performance', header: 'Tunjangan Performa', width: 14, type: 'money', group: 'salary' },
  { key: 'housing', header: 'Tunjangan Perumahan', width: 14, type: 'money', group: 'salary' },
  { key: 'meal', header: 'Uang Makan', width: 14, type: 'money', group: 'salary' },
  { key: 'attendance_premium', header: 'Premi Kehadiran', width: 14, type: 'money', group: 'salary' },
  { key: 'service', header: 'Tunjangan Service', width: 14, type: 'money', group: 'salary' },
];

const read = (employee, c) => {
  const value = c.group ? employee[c.group]?.[c.key] : employee[c.key];
  if (c.options) return c.options[value] ?? '';
  return c.type === 'money' || c.type === 'number' ? Number(value) || 0 : value ?? '';
};

export const exportEmployees = (employees) => downloadXlsx(file(`Data Karyawan ${today()}`), [{
  name: 'Karyawan',
  freeze: 2,
  columns: EMPLOYEE_COLUMNS.map((c) => col(c.header, c.width, c.type)),
  rows: employees.map((e) => EMPLOYEE_COLUMNS.map((c) => read(e, c))),
}]);

export function downloadTemplate() {
  const sample = { employee_no: 'EMP001', full_name: 'Contoh Karyawan', email: 'contoh@perusahaan.co.id', phone: '081234567890', department: 'Production', position: 'Operator', employment_type: 'tetap', join_date: '2024-06-01', leave_quota: app.settings.annual_leave_quota,
    details: { gender: 'L', birth_place: 'Cirebon', birth_date: '1998-04-12', address: 'Jl. Contoh No. 12', ptkp_status: 'TK/0', bank_name: 'BCA', bank_account_no: '1234567890', bank_account_name: 'Contoh Karyawan' },
    salary: { basic_salary: 3000000, position_allowance: 200000, meal: 330000, attendance_premium: 100000 } };
  return downloadXlsx('Template Impor Karyawan.xlsx', [
    { name: 'Karyawan', freeze: 2, columns: EMPLOYEE_COLUMNS.map((c) => col(c.header, c.width, c.type)), rows: [EMPLOYEE_COLUMNS.map((c) => read(sample, c))] },
    { name: 'Petunjuk', title: 'Petunjuk Pengisian', columns: [col('Kolom', 26), col('Aturan', 90)], rows: [
      ['Baris contoh', 'Hapus baris contoh di lembar Karyawan sebelum mengisi.'],
      ['ID Karyawan', 'Wajib dan tidak boleh sama. ID yang sudah ada di aplikasi akan diperbarui; sel kosong tidak menimpa data lama.'],
      ['Nama Lengkap', 'Wajib.'],
      ['Email', 'Dipakai untuk masuk ke aplikasi. Karyawan tanpa email boleh memakai alamat dengan domain perusahaan, misalnya emp012@namaperusahaan.co.id. Tidak ada email yang dikirim ke sana.'],
      ['Status Kerja', `Salah satu dari: ${Object.values(EMPLOYMENT).join(', ')}.`],
      ['Tanggal', 'Format tanggal Excel, atau teks TTTT-BB-HH / HH/BB/TTTT.'],
      ['Status PTKP', 'TK/0, TK/1, TK/2, TK/3, K/0, K/1, K/2, atau K/3. Bila kosong dianggap TK/0.'],
      ['Gaji dan tunjangan', 'Angka rupiah per bulan tanpa titik dan tanpa Rp.'],
    ] },
  ]);
}

// Payroll ---------------------------------------------------------------------------------------------------------

const periodNote = (p) => `Periode ${dateRange(p.start_date, p.end_date)}${p.pay_date ? `, dibayar ${dateShort(p.pay_date)}` : ''}`;
const who = [col('ID', 11), col('Nama', 26), col('Departemen', 18), col('Jabatan', 18)];
const whoRow = (s) => [s.employee.employee_no, s.employee.full_name, s.employee.department, s.employee.position];

export const payrollSheet = (period, slips) => ({
  name: 'Payroll', title: `Payroll ${monthLong(period.period_month)}`, note: periodNote(period), totals: true, freeze: 2,
  columns: [...who, ...INCOME.map((c) => col(c.label, 14, 'money')), col('Total Pendapatan', 16, 'money'), ...DEDUCTIONS.map((c) => col(c.label, 14, 'money')), col('Total Potongan', 16, 'money'), col('Gaji Bersih', 16, 'money'), col('Catatan', 60)],
  rows: slips.map((s) => [...whoRow(s), ...INCOME.map((c) => Number(s.income[c.key]) || 0), +s.gross, ...DEDUCTIONS.map((c) => Number(s.deductions[c.key]) || 0), +s.total_deductions, +s.net, s.notes]),
});
export const transferSheet = (period, slips) => ({
  name: 'Transfer', title: `Daftar Transfer Gaji ${monthLong(period.period_month)}`, note: periodNote(period), totals: true, freeze: 2,
  columns: [col('ID', 11), col('Nama Karyawan', 26), col('Bank', 14), col('No Rekening', 20), col('Atas Nama', 26), col('Jumlah Transfer', 17, 'money'), col('Berita', 28)],
  rows: slips.map((s) => [s.employee.employee_no, s.employee.full_name, s.employee.bank_name, s.employee.bank_account_no, s.employee.bank_account_name, +s.net, `Gaji ${monthLong(period.period_month)}`]),
});
export const bpjsSheet = (period, slips) => ({
  name: 'BPJS', title: `Iuran BPJS ${monthLong(period.period_month)}`, note: periodNote(period), totals: true, freeze: 2,
  columns: [col('ID', 11), col('Nama', 26), col('No BPJS Kesehatan', 19), col('No BPJS Ketenagakerjaan', 22), ...['Kesehatan Karyawan', 'Kesehatan Perusahaan', 'JHT Karyawan', 'JHT Perusahaan', 'JP Karyawan', 'JP Perusahaan', 'JKK Perusahaan', 'JKM Perusahaan'].map((h) => col(h, 14, 'money'))],
  rows: slips.map((s) => [s.employee.employee_no, s.employee.full_name, s.employee.bpjs_health_no, s.employee.bpjs_employment_no, +s.deductions.bpjsHealth, +s.employer.health, +s.deductions.bpjsJht, +s.employer.jht, +s.deductions.bpjsJp, +s.employer.jp, +s.employer.jkk, +s.employer.jkm]),
});
export const taxSheet = (period, slips) => ({
  name: 'PPh 21', title: `PPh Pasal 21 ${monthLong(period.period_month)}`, note: periodNote(period), totals: true, freeze: 2,
  columns: [col('ID', 11), col('Nama', 26), col('NIK', 20), col('NPWP', 20), col('PTKP', 9, 'center'), col('Cara Hitung', 14), col('Kategori TER', 12, 'center'), col('Tarif %', 9, 'decimal'), col('Penghasilan Bruto', 18, 'money'), col('PPh 21 Dipotong', 16, 'money')],
  rows: slips.map((s) => [s.employee.employee_no, s.employee.full_name, s.employee.nik, s.employee.npwp, s.tax.status, { ter: 'TER Bulanan', tahunan: 'Tahunan' }[s.tax.method] ?? 'Manual', s.tax.category ?? '', s.tax.rate ?? '', Math.round(s.tax.month_gross ?? 0), Number(s.deductions.pph21) || 0]),
});
export const exportSheets = (name, sheets) => downloadXlsx(file(name), sheets);

export const exportLeave = (year, employees, balances) => {
  const byId = new Map(balances.map((b) => [b.employee_id, b]));
  return downloadXlsx(file(`Saldo Cuti ${year}`), [{
    name: 'Saldo Cuti', title: `Saldo Cuti Tahunan ${year}`, note: 'Dipinjam = cuti yang diambil sebelum hak cutinya mulai. Hari itu dipotong dari jatah tahun haknya mulai.', freeze: 2,
    columns: [col('ID', 11), col('Nama', 26), col('Departemen', 18), col('Tanggal Masuk', 14, 'date'), col('Hak Cuti Mulai', 15, 'date'), ...['Jatah', 'Penyesuaian', 'Diambil', 'Cuti Bersama', 'Menunggu', 'Sisa', 'Dipinjam'].map((h) => col(h, 13, 'center'))],
    rows: employees.filter((e) => byId.has(e.id)).map((e) => {
      const b = byId.get(e.id);
      return [e.employee_no, e.full_name, e.department, e.join_date, b.eligible_from, b.quota, b.adjustment, b.used - b.joint, b.joint, b.pending, b.remaining, b.borrowed];
    }),
  }]);
};

// Cadangan: seluruh isi database, satu lembar per tabel ---------------------------------------------------------------

const TABLES = { employees: 'employee_no', employee_details: 'employee_id', employee_salaries: 'employee_id', departments: 'name', attendance: 'work_date', leave_requests: 'created_at', overtime_requests: 'created_at', attendance_corrections: 'created_at',
  leave_quotas: 'year', leave_types: 'sort_order', holidays: 'holiday_date', work_schedules: 'start_date', work_hours: 'weekday', payroll_periods: 'period_month', payslips: 'updated_at', company_settings: 'id', employee_documents: 'created_at',
  posts: 'created_at', post_comments: 'created_at', post_reads: 'read_at' };

export async function exportBackup() {
  const sheets = [];
  for (const [table, order] of Object.entries(TABLES)) {
    const key = { employee_details: 'employee_id', employee_salaries: 'employee_id', leave_types: 'code', holidays: 'holiday_date', leave_quotas: 'employee_id', work_hours: 'schedule_id', post_reads: 'employee_id' }[table] ?? 'id';
    const rows = await fetchAll(() => db.from(table).select('*').order(order).order(key));
    const keys = rows.length ? Object.keys(rows[0]) : ['kosong'];
    sheets.push({ name: table, columns: keys.map((k) => col(k, 18)), rows: rows.map((r) => keys.map((k) => (r[k] !== null && typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k]))) });
  }
  await downloadXlsx(file(`Cadangan PeopleHub ${today()} ${timeOf(now()).replace('.', '-')}`), sheets);
}
