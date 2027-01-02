// Menyambungkan mesin hitung (domain/payroll.js) dengan data di Supabase

import { AppError, db, fetchAll, rpc, run } from '../core/api.js';
import { addDays, eachDay, fullMonths, monthEnd, monthStart, weekday } from '../core/date.js';
import { app, dayOn, daysPerWeek, holidayOn, isAdmin, isWorkday, loadApp, loadDays, scheduleOn, specialOn } from '../core/store.js';
import { hourlyWage, weighOvertime } from '../domain/overtime.js';
import { calculatePayslip, calculateThr, contractCompensation, monthsDue, wageOf } from '../domain/payroll.js';
import { STATUS } from '../domain/status.js';
import { summary } from './attendance.js';
import { leaveBalances, listFullEmployees } from './employees.js';
import { listOvertime } from './requests.js';
import { rulesFor } from './rules.js';

export const listPeriods = () => run(db.from('payroll_periods').select('*, payslips(gross, net, employer)').order('period_month', { ascending: false }).limit(24));
export const getPeriod = (id) => run(db.from('payroll_periods').select('*').eq('id', id).maybeSingle());
export const openPeriod = (month, start, end, payDate) => rpc('open_payroll_period', { p_month: `${month}-01`, p_start: start, p_end: end, p_pay_date: payDate });
export const setPeriodStatus = (id, status, payDate = null) => rpc('set_payroll_status', { p_period: id, p_status: status, p_pay_date: payDate });
export const deletePeriod = (id) => rpc('delete_payroll_period', { p_period: id });
export const periodChecks = (id) => rpc('payroll_checks', { p_period: id });

export const listSlips = async (periodId) => (await fetchAll(() => db.from('payslips').select('*').eq('period_id', periodId).order('id')))
  .sort((a, b) => a.employee.full_name.localeCompare(b.employee.full_name));

const SNAPSHOT = ['employee_no', 'full_name', 'department', 'position', 'join_date'];
const SNAPSHOT_DETAIL = ['nik', 'npwp', 'ptkp_status', 'bank_name', 'bank_account_no', 'bank_account_name', 'bpjs_health_no', 'bpjs_employment_no'];
const pick = (object, keys) => Object.fromEntries(keys.map((k) => [k, object[k]]));

/** Nilai gaji per komponen: kolom bawaan dan komponen buatan sendiri menjadi satu */
export const amountsOf = ({ extra, ...salary }) => ({ ...salary, ...extra });

/** Karyawan digaji bila ada komponen bulanan atau harian yang terisi. Premi dan nilai bawaan saja belum cukup. */
const isPaid = (amounts, rules) => rules.components.some((c) => c.active && c.group === 'income' && ['monthly', 'daily'].includes(c.method) && Number(amounts[c.source ?? c.key]) > 0);

function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) groups.set(row[key], [...(groups.get(row[key]) ?? []), row]);
  return groups;
}

/** Sisa cuti di slip. Yang haknya belum terbit ditulis minus sebanyak hari yang sudah dipinjam. */
const leaveOnSlip = (balance, date) => (balance ? (balance.eligible_from > date ? 0 - balance.borrowed : balance.remaining) : null);

/**
 * Jenjang upah lembur pada suatu tanggal. Perusahaan dengan 6 hari kerja punya jenjang sendiri bila
 * libur resminya jatuh di hari kerja terpendek.
 */
function patternOf(dayType, date) {
  if (dayType !== 'holiday') return 'workday';
  if (daysPerWeek(date) < 6) return 'holiday5';
  const lengths = Object.values(scheduleOn(date).days).map((d) => d.work);
  const shortest = weekday(date) in scheduleOn(date).days && dayOn(date).work === Math.min(...lengths) && Math.min(...lengths) < Math.max(...lengths);
  return shortest && holidayOn(date, null)?.kind === 'nasional' ? 'holiday6_short' : 'holiday6';
}

/** Satu huruf per tanggal untuk kalender di slip: huruf status, L masuk di hari libur, U libur tidak dibayar, - libur, . tanpa catatan */
const stripOf = (days, period, employee) => eachDay(period.start_date, period.end_date).map((date) => {
  const status = days?.[date]?.[0];
  if (!isWorkday(date, employee)) return status ? 'L' : specialOn(date, employee)?.effect === 'tanpa_upah' && isWorkday(date, null) ? 'U' : '-';
  return status ? STATUS[status].letter : '.';
}).join('');

/** Bahan perhitungan satu periode untuk setiap karyawan yang digaji */
export async function payrollSource(period) {
  const year = period.period_month.slice(0, 4);
  const [rules, employees, sums, matrix, overtime, balances, earlier] = await Promise.all([
    rulesFor(period.period_month, { fresh: true }),
    listFullEmployees(),
    summary(period.start_date, period.end_date),
    rpc('attendance_matrix', { p_from: period.start_date, p_to: period.end_date }),
    rpc('payroll_overtime', { p_period: period.id }),
    leaveBalances(+year),
    // Slip bulan-bulan sebelumnya di tahun yang sama, untuk PPh 21 masa pajak terakhir
    fetchAll(() => db.from('payslips').select('employee_id, tax, deductions, payroll_periods!inner(period_month)')
      .gte('payroll_periods.period_month', `${year}-01-01`).lt('payroll_periods.period_month', period.period_month).order('id')),
    loadDays(period.start_date, period.end_date),
    loadApp(), // libur, jam kerja, dan unit yang baru diubah HR lain
  ]);
  const employeeById = new Map(employees.map((e) => [e.id, { ...e, amounts: amountsOf(e.salary) }]));
  const daysById = new Map(matrix.map((m) => [m.employee_id, m.days]));
  const balanceById = new Map(balances.map((b) => [b.employee_id, b]));
  const overtimeById = groupBy(overtime.map((r) => ({ ...r, pattern: patternOf(r.day_type, r.work_date) })), 'employee_id');
  const earlierById = groupBy(earlier, 'employee_id');

  return sums.filter((s) => isPaid(employeeById.get(s.employee_id).amounts, rules)).map((s) => {
    const employee = employeeById.get(s.employee_id);
    const slips = (earlierById.get(employee.id) ?? []).sort((a, b) => a.payroll_periods.period_month.localeCompare(b.payroll_periods.period_month));
    const total = (get) => slips.reduce((t, slip) => t + (Number(get(slip)) || 0), 0);
    return {
      employee,
      rules,
      summary: s,
      strip: stripOf(daysById.get(employee.id), period, employee.id),
      daysPerWeek: daysPerWeek(period.end_date),
      months: fullMonths(employee.join_date, addDays(period.end_date, 1)),
      overtime: overtimeById.get(employee.id) ?? [],
      leaveRemaining: leaveOnSlip(balanceById.get(employee.id), period.end_date),
      monthsDue: monthsDue(period.period_month, employee.join_date, rules.cutoff_day),
      isLastTaxMonth: period.period_month.slice(5, 7) === '12' || (employee.resign_date != null && employee.resign_date <= period.end_date),
      ytd: {
        gross: total((x) => x.tax.month_gross), pension: total((x) => x.tax.month_pension), months: slips.length, regular: slips[0]?.tax.regular ?? null,
        withheld: total((x) => x.deductions.pph21), own: total((x) => x.tax.own ?? x.deductions.pph21),
      },
      // Kontrak yang berakhir di periode ini berhak atas uang kompensasi
      compensation: employee.employment_type === 'kontrak' && employee.contract_end_date >= period.start_date && employee.contract_end_date <= period.end_date
        ? contractCompensation(employee.amounts, employee.join_date, addDays(employee.contract_end_date, 1), rules) : 0,
    };
  }).sort((a, b) => a.employee.full_name.localeCompare(b.employee.full_name));
}

const mapOf = (lines, group) => Object.fromEntries(lines.filter((l) => l.group === group).map((l) => [l.key, l.amount]));

/** Hitung satu karyawan. overrides = nilai yang diubah HR: { income, deductions, note } */
export function calculateRow(person, overrides) {
  const { employee, leaveRemaining } = person;
  const result = calculatePayslip({ ...person, amounts: employee.amounts, details: employee.details, overrides });
  const row = {
    employee_id: employee.id,
    employee: {
      ...pick(employee, SNAPSHOT), units: app.units.get(employee.unit_id)?.names ?? [], ...pick(employee.details, SNAPSHOT_DETAIL), weekday_hours: result.overtime.weekdayHours, holiday_hours: result.overtime.holidayHours,
      leave_remaining: leaveRemaining, hourly: Math.round(result.overtime.hourly), flags: result.flags, compensation: person.compensation, layout: person.rules.slip,
    },
    attendance: { ...person.summary, strip: person.strip },
    overtime: result.overtime.records,
    lines: result.lines.filter((l) => l.amount).map(({ key, group, label, note, basis, amount }) => ({ key, group, label, note, basis, amount })),
    income: mapOf(result.lines, 'income'),
    deductions: mapOf(result.lines, 'deduction'),
    employer: result.employer,
    tax: result.tax,
    overrides,
    notes: [result.notes, overrides.note].filter(Boolean).join('. '),
  };
  return { result, row };
}

/** Hitung semua karyawan. Nilai yang pernah diubah HR dipertahankan; `change` boleh menambah perubahan baru. */
export async function calculatePeriod(period, change = (overrides) => overrides) {
  const [people, slips] = await Promise.all([payrollSource(period), listSlips(period.id)]);
  if (!people.length) throw new AppError('Belum ada karyawan yang gajinya terisi pada periode ini. Isi gaji di halaman Karyawan dulu.');
  const saved = new Map(slips.map((s) => [s.employee_id, s.overrides]));
  const rows = people.map((p) => calculateRow(p, change(saved.get(p.employee.id) ?? {}, p)).row);
  return rpc('save_payslips', { p_period: period.id, p_rows: rows, p_replace: true });
}

export const saveSlip = (periodId, row) => rpc('save_payslips', { p_period: periodId, p_rows: [row], p_replace: false });

/** Isi THR untuk karyawan terpilih, dihitung dari masa kerja sampai hari raya */
export const fillThr = (period, ids, holidayDate) => calculatePeriod(period, (overrides, { employee, rules }) => (ids.has(employee.id)
  ? { ...overrides, income: { ...overrides.income, thr: calculateThr(employee.amounts, employee.join_date, holidayDate, rules) } } : overrides));

/** Upah sejam karyawan untuk perkiraan lembur, sebelum tunjangan harian diketahui */
export const hourlyOf = (salary, rules) => hourlyWage(wageOf(amountsOf(salary), rules), rules.overtime);
export const weighOn = (hours, dayType, date, rules) => weighOvertime(hours, patternOf(dayType, date), rules.overtime);

/** Lembur sebulan. Nilai rupiahnya hanya dihitung untuk HR, dan angka akhirnya ada di slip gaji. */
export async function monthlyOvertime(month) {
  const [rows, employees, rules] = await Promise.all([listOvertime(monthStart(month), monthEnd(month)), isAdmin() ? listFullEmployees() : [], rulesFor(monthStart(month))]);
  const hourly = new Map(employees.map((e) => [e.id, hourlyOf(e.salary, rules)]));
  const hours = new Map();
  for (const row of rows) {
    if (!hourly.has(row.employee_id)) continue;
    const weight = weighOn(+row.hours, row.day_type, row.work_date, rules);
    row.value = (weight.first + weight.rest) * hourly.get(row.employee_id);
    if (row.status === 'approved') hours.set(row.employee_id, (hours.get(row.employee_id) ?? 0) + weight.hours);
  }
  const { meal_hours: step, meal_amount: amount } = rules.overtime;
  return { month, rows, rules, meal: [...hours.values()].reduce((total, h) => total + (step > 0 ? Math.floor(h / step + 1e-9) * amount : 0), 0) };
}
