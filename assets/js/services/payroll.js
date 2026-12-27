// Menyambungkan mesin hitung (domain/payroll.js) dengan data di Supabase

import { AppError, db, fetchAll, rpc, run } from '../core/api.js';
import { monthEnd, monthStart } from '../core/date.js';
import { app, daysPerWeek, isAdmin } from '../core/store.js';
import { hourlyWage, overtimeMeal, overtimeValue } from '../domain/overtime.js';
import { calculatePayslip, calculateThr, monthsDue } from '../domain/payroll.js';
import { summary } from './attendance.js';
import { leaveBalances, listFullEmployees } from './employees.js';
import { listOvertime } from './requests.js';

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

const SALARY = ['basic_salary', 'position_allowance', 'performance', 'housing', 'meal', 'service'];
const isPaid = (salary) => SALARY.some((key) => Number(salary[key]) > 0);

function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) groups.set(row[key], [...(groups.get(row[key]) ?? []), row]);
  return groups;
}

/** Sisa cuti di slip. Yang haknya belum terbit ditulis minus sebanyak hari yang sudah dipinjam. */
const leaveOnSlip = (balance, date) => (balance ? (balance.eligible_from > date ? 0 - balance.borrowed : balance.remaining) : null);

/** Bahan perhitungan satu periode untuk setiap karyawan yang digaji */
export async function payrollSource(period) {
  const year = period.period_month.slice(0, 4);
  const [employees, sums, overtime, balances, earlier] = await Promise.all([
    listFullEmployees(),
    summary(period.start_date, period.end_date),
    rpc('payroll_overtime', { p_period: period.id }),
    leaveBalances(+year),
    // Slip bulan-bulan sebelumnya di tahun yang sama, untuk PPh 21 masa pajak terakhir
    fetchAll(() => db.from('payslips').select('employee_id, tax, deductions, payroll_periods!inner(period_month)')
      .gte('payroll_periods.period_month', `${year}-01-01`).lt('payroll_periods.period_month', period.period_month).order('id')),
  ]);
  const employeeById = new Map(employees.map((e) => [e.id, e]));
  const balanceById = new Map(balances.map((b) => [b.employee_id, b]));
  const overtimeById = groupBy(overtime, 'employee_id');
  const earlierById = groupBy(earlier, 'employee_id');

  return sums.filter((s) => isPaid(employeeById.get(s.employee_id).salary)).map((s) => {
    const employee = employeeById.get(s.employee_id);
    const slips = earlierById.get(employee.id) ?? [];
    const total = (get) => slips.reduce((t, slip) => t + (Number(get(slip)) || 0), 0);
    return {
      employee,
      summary: s,
      daysPerWeek: daysPerWeek(period.end_date),
      overtime: overtimeById.get(employee.id) ?? [],
      leaveRemaining: leaveOnSlip(balanceById.get(employee.id), period.end_date),
      monthsDue: monthsDue(period.period_month, employee.join_date, app.settings.payroll_policy.cutoff_day),
      isLastTaxMonth: period.period_month.slice(5, 7) === '12' || (employee.resign_date != null && employee.resign_date <= period.end_date),
      ytd: { gross: total((x) => x.tax.month_gross), pension: total((x) => x.tax.month_pension), withheld: total((x) => x.deductions.pph21), months: slips.length },
    };
  }).sort((a, b) => a.employee.full_name.localeCompare(b.employee.full_name));
}

/** Hitung satu karyawan. overrides = nilai yang diubah HR: { income, deductions, note } */
export function calculateRow(person, overrides) {
  const { employee, overtime, leaveRemaining } = person;
  const result = calculatePayslip({
    salary: employee.salary, details: employee.details, summary: person.summary, overtime, overrides, isLastTaxMonth: person.isLastTaxMonth, monthsDue: person.monthsDue, ytd: person.ytd,
    policy: app.settings.payroll_policy, daysPerWeek: person.daysPerWeek,
  });
  const row = {
    employee_id: employee.id,
    employee: { ...pick(employee, SNAPSHOT), ...pick(employee.details, SNAPSHOT_DETAIL), weekday_hours: result.overtime.weekdayHours, holiday_hours: result.overtime.holidayHours, leave_remaining: leaveRemaining },
    attendance: person.summary,
    overtime: result.overtime.records,
    income: result.income,
    deductions: result.deductions,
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
export const fillThr = (period, ids, holidayDate) => calculatePeriod(period, (overrides, { employee }) => (ids.has(employee.id)
  ? { ...overrides, income: { ...overrides.income, thr: calculateThr(employee.salary, employee.join_date, holidayDate) } } : overrides));

/** Lembur sebulan. Nilai rupiahnya hanya dihitung untuk HR. */
export async function monthlyOvertime(month) {
  const [rows, employees] = await Promise.all([listOvertime(monthStart(month), monthEnd(month)), isAdmin() ? listFullEmployees() : []]);
  const policy = app.settings.payroll_policy;
  const salaries = new Map(employees.map((e) => [e.id, { basic_salary: +e.salary.basic_salary, position_allowance: +e.salary.position_allowance }]));
  const hours = new Map();
  for (const row of rows) {
    const salary = salaries.get(row.employee_id);
    if (!salary) continue;
    const value = overtimeValue(+row.hours, row.day_type, hourlyWage(salary, policy), policy, daysPerWeek(row.work_date));
    row.value = value.overtime + value.holidayWork + value.holidayOT;
    if (row.status === 'approved') hours.set(row.employee_id, (hours.get(row.employee_id) ?? 0) + +row.hours);
  }
  return { month, rows, meal: [...hours.values()].reduce((total, h) => total + overtimeMeal(h, policy), 0) };
}
