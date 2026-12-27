// Mesin payroll: fungsi murni, tanpa akses database, supaya mudah diuji (lihat folder tests).

import { summarizeOvertime } from './overtime.js';
import { finalTax, monthlyTax } from './tax.js';
import { fullMonths } from '../core/date.js';

/** Komponen pendapatan, urut seperti slip gaji perusahaan. auto = dihitung sistem. */
export const INCOME = [
  { key: 'basicSalary', label: 'Basic Salary', note: 'Gaji Pokok', source: 'basic_salary' },
  { key: 'positionAllowance', label: 'Position Allow.', note: 'Tunjangan Jabatan', source: 'position_allowance' },
  { key: 'performance', label: 'Performance', note: 'Tunjangan Performa', source: 'performance' },
  { key: 'housing', label: 'Housing', note: 'Tunjangan Perumahan', source: 'housing' },
  { key: 'meal', label: 'Meal Allow.', note: 'Uang Makan', source: 'meal' },
  { key: 'attendance', label: 'Attendance', note: 'Premi Kehadiran', source: 'attendance_premium' },
  { key: 'service', label: 'Service Allow.', note: 'Tunjangan Service', source: 'service' },
  { key: 'overtime', label: 'Overtime', note: 'Lembur Hari Kerja' },
  { key: 'holidayWork', label: 'Holiday Work', note: 'Lembur Hari Libur' },
  { key: 'holidayOT', label: 'Holiday OT', note: 'Lembur Hari Libur Di Atas Jam Normal' },
  { key: 'otMeal', label: 'OT Meal', note: 'Uang Makan Lembur' },
  { key: 'lateComing', label: 'Late Coming', manual: true },
  { key: 'bizTrip', label: 'Biz Trip', note: 'Perjalanan Dinas', manual: true },
  { key: 'incentive', label: 'Incentive', note: 'Insentif', manual: true },
  { key: 'bonus', label: 'Bonus', manual: true },
  { key: 'thr', label: 'THR', note: 'Tunjangan Hari Raya', manual: true },
  { key: 'reimbursement', label: 'Reimbursement', note: 'Penggantian Biaya, Tidak Kena Pajak', manual: true, untaxed: true },
  { key: 'adjustment', label: 'Adjustment', note: 'Penyesuaian', manual: true, signed: true },
  { key: 'emben', label: 'EMBEN', manual: true },
];

export const DEDUCTIONS = [
  { key: 'bpjsHealth', label: 'BPJS Health', note: 'BPJS Kesehatan' },
  { key: 'bpjsJht', label: 'BPJS JHT', note: 'Jaminan Hari Tua' },
  { key: 'bpjsJp', label: 'BPJS JP', note: 'Jaminan Pensiun' },
  { key: 'pph21', label: 'Income Tax (PPh21)', note: 'Pajak Penghasilan', signed: true },
  { key: 'absenceDed', label: 'Absence Deduction', note: 'Alfa Dan Izin Tidak Dibayar' },
  { key: 'lateDed', label: 'Late Deduction', note: 'Potongan Telat' },
  { key: 'attendanceDed', label: 'Attendance Ded.', note: 'Potongan Kehadiran Lain', manual: true },
  { key: 'otherDed', label: 'Other', note: 'Potongan Lain', manual: true },
];

const round = (value) => Math.round(Number(value) || 0);
const sum = (object) => Object.values(object).reduce((a, b) => a + b, 0);
const percent = (base, rate) => Math.round(base * (Number(rate) || 0) / 100);

/**
 * Hitung satu slip gaji.
 * @param input.salary     baris employee_salaries
 * @param input.details    baris employee_details (PTKP dan kepesertaan BPJS)
 * @param input.summary    baris attendance_summary untuk periode ini
 * @param input.overtime   lembur disetujui yang dibayar di periode ini
 * @param input.policy     company_settings.payroll_policy
 * @param input.daysPerWeek jumlah hari kerja seminggu
 * @param input.isLastTaxMonth  true untuk Desember atau bulan terakhir bekerja
 * @param input.ytd        { gross, pension, withheld, months } dari slip sebelumnya di tahun yang sama
 * @param input.monthsDue  banyaknya bulan gaji yang seharusnya ada tahun ini, termasuk bulan ini
 * @param input.overrides  { income: {}, deductions: {} } nilai yang diubah HR
 */
export function calculatePayslip(input) {
  const { details, summary, overtime = [], policy, daysPerWeek = 5, isLastTaxMonth = false } = input;
  const ytd = input.ytd ?? { gross: 0, pension: 0, withheld: 0, months: 0 };
  const manual = { income: input.overrides?.income ?? {}, deductions: input.overrides?.deductions ?? {} };
  const salary = Object.fromEntries(Object.entries(input.salary).map(([k, v]) => [k, Number(v) || 0]));
  const notes = [];

  // Masuk atau keluar di tengah periode: komponen tetap dihitung sesuai hari kerja yang dijalani
  const ratio = summary.period_workdays > 0 ? Math.min(1, summary.workdays / summary.period_workdays) : 1;
  if (ratio < 1) notes.push(`Prorata ${summary.workdays} dari ${summary.period_workdays} hari kerja`);

  const voided = [...(summary.premium_void ?? [])];
  if (policy.premium_void_absent && summary.alfa > 0) voided.push('Alfa');
  if (policy.premium_void_late && summary.late_count > 0) voided.push('Telat');
  if (voided.length && salary.attendance_premium > 0) notes.push(`Premi kehadiran hangus: ${voided.join(', ')}`);

  const ot = summarizeOvertime(overtime, salary, policy, daysPerWeek);
  const autoIncome = Object.fromEntries(INCOME.map(({ key, source }) => [key, source ? round(salary[source] * ratio) : 0]));
  Object.assign(autoIncome, {
    attendance: voided.length ? 0 : autoIncome.attendance,
    overtime: round(ot.overtime),
    holidayWork: round(ot.holidayWork),
    holidayOT: round(ot.holidayOT),
    otMeal: round(ot.meal),
  });
  const income = apply(autoIncome, manual.income);

  const fixed = salary.basic_salary + salary.position_allowance;
  const healthBase = Math.min(fixed, policy.bpjs_health_cap || Infinity);
  const pensionBase = Math.min(fixed, policy.bpjs_jp_cap || Infinity);
  const lateUnits = { per_minute: summary.late_minutes, per_event: summary.late_count }[policy.late_deduction] ?? 0;
  const autoDeductions = {
    bpjsHealth: details.bpjs_health_enrolled ? percent(healthBase, policy.bpjs_health_rate) : 0,
    bpjsJht: details.bpjs_jht_enrolled ? percent(fixed, policy.bpjs_jht_rate) : 0,
    bpjsJp: details.bpjs_jp_enrolled ? percent(pensionBase, policy.bpjs_jp_rate) : 0,
    pph21: 0,
    absenceDed: policy.absence_deduction ? round(fixed / (policy.daily_divisor || 21) * summary.unpaid_days) : 0,
    lateDed: round(lateUnits * (Number(policy.late_deduction_amount) || 0)),
    attendanceDed: 0,
    otherDed: 0,
  };
  const deductions = apply(autoDeductions, manual.deductions);

  const employer = {
    health: details.bpjs_health_enrolled ? percent(healthBase, policy.bpjs_health_company) : 0,
    jht: details.bpjs_jht_enrolled ? percent(fixed, policy.bpjs_jht_company) : 0,
    jp: details.bpjs_jp_enrolled ? percent(pensionBase, policy.bpjs_jp_company) : 0,
    jkk: details.bpjs_jht_enrolled ? percent(fixed, policy.bpjs_jkk_company) : 0,
    jkm: details.bpjs_jht_enrolled ? percent(fixed, policy.bpjs_jkm_company) : 0,
  };

  // Penghasilan bruto untuk pajak termasuk premi BPJS Kesehatan, JKK, dan JKM yang dibayar perusahaan
  const untaxed = INCOME.filter((c) => c.untaxed).reduce((total, c) => total + income[c.key], 0);
  const lost = deductions.absenceDed + deductions.lateDed + deductions.attendanceDed;
  const taxGross = Math.max(0, sum(income) - untaxed - lost + employer.health + employer.jkk + employer.jkm);
  const pension = deductions.bpjsJht + deductions.bpjsJp;
  let tax = { method: 'manual', tax: 0 };
  if (policy.tax_method === 'ter') {
    // Hitungan setahun hanya benar bila semua slip tahun ini ada di aplikasi. Bila belum, pakai tarif bulanan dan minta HR memeriksa.
    const incomplete = isLastTaxMonth && ytd.months + 1 < (input.monthsDue ?? 0);
    tax = isLastTaxMonth && !incomplete
      ? finalTax({ gross: ytd.gross + taxGross, pension: ytd.pension + pension, months: ytd.months + 1, withheld: ytd.withheld }, details.ptkp_status)
      : { ...monthlyTax(taxGross, details.ptkp_status), incomplete };
  }
  autoDeductions.pph21 = tax.tax;
  deductions.pph21 = manual.deductions.pph21 ?? tax.tax;

  const gross = sum(income);
  const totalDeductions = sum(deductions);
  return {
    income,
    deductions,
    employer,
    auto: { income: autoIncome, deductions: autoDeductions },
    tax: { ...tax, status: details.ptkp_status, month_gross: taxGross, month_pension: pension },
    overtime: { ...ot, records: overtime.map((r) => ({ id: r.id, work_date: r.work_date, hours: Number(r.hours), day_type: r.day_type })) },
    gross,
    totalDeductions,
    net: gross - totalDeductions,
    ratio,
    notes: notes.join('. '),
  };
}

function apply(auto, manual) {
  return Object.fromEntries(Object.entries(auto).map(([key, value]) => [key, manual[key] == null ? value : round(manual[key])]));
}

/** THR keagamaan: satu bulan upah untuk masa kerja 12 bulan, prorata untuk 1-11 bulan (Permenaker 6/2016) */
export function calculateThr(salary, joinDate, holidayDate) {
  const months = Math.min(12, fullMonths(joinDate, holidayDate));
  return round((Number(salary.basic_salary) + Number(salary.position_allowance)) * months / 12);
}

/** Banyaknya gaji yang seharusnya diterima dari Januari (atau sejak masuk kerja) sampai bulan ini */
export function monthsDue(periodMonth, joinDate, cutoff) {
  const [year, month] = periodMonth.split('-').map(Number);
  const [joinYear, joinMonth, joinDay] = joinDate.split('-').map(Number);
  const first = joinYear < year ? 1 : joinMonth + (cutoff && joinDay > cutoff ? 1 : 0);
  return Math.max(1, month - first + 1);
}

/** Tanggal awal dan akhir periode gaji. cutoff 0 = satu bulan kalender; 25 = tanggal 26 sampai 25. */
export function periodRange(month, cutoff) {
  const [year, m] = month.split('-').map(Number);
  const iso = (y, mo, d) => new Date(Date.UTC(y, mo, d)).toISOString().slice(0, 10);
  if (!cutoff) return { start: iso(year, m - 1, 1), end: iso(year, m, 0) };
  return { start: iso(year, m - 2, cutoff + 1), end: iso(year, m - 1, cutoff) };
}
