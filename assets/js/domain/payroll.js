// Mesin payroll: fungsi murni, tanpa akses database, supaya mudah diuji (lihat folder tests).
// Setiap baris slip berisi hasil akhir beserta cara menghitungnya, misalnya "22 hari x Rp15.000".

import { fullMonths } from '../core/date.js';
import { decimal, number, rupiah } from '../core/format.js';
import { compileFormula } from './formula.js';
import { hourlyWage, mealCount, overtimePeaks, summarizeOvertime } from './overtime.js';
import { OFFICIAL, taxPolicy } from './rules.js';
import { finalTax, grossUp, monthlyTax } from './tax.js';

const round = (value) => Math.round(Number(value) || 0);
const percent = (base, rate) => Math.round(base * (Number(rate) || 0) / 100);
const total = (lines) => lines.reduce((sum, line) => sum + line.amount, 0);

/** Nama yang boleh dipakai di rumus sendiri */
export const FORMULA_NAMES = {
  nilai: 'Nilai komponen ini pada data gaji karyawan',
  gaji_pokok: 'Gaji pokok sebulan',
  upah_tetap: 'Gaji pokok dan semua tunjangan tetap',
  upah_sehari: 'Upah tetap dibagi 21 atau 25 hari',
  hari_kerja: 'Hari kerja karyawan pada periode ini',
  hari_kerja_penuh: 'Seluruh hari kerja pada periode ini',
  hadir: 'Hari hadir',
  setengah_hari: 'Hari masuk setengah hari',
  dinas: 'Hari dinas luar',
  training: 'Hari training',
  izin: 'Hari izin',
  sakit: 'Hari sakit',
  cuti: 'Hari cuti tahunan',
  alfa: 'Hari alfa',
  telat: 'Berapa kali telat',
  menit_telat: 'Jumlah menit telat',
  jam_lembur: 'Semua jam lembur',
  jam_lembur_libur: 'Jam lembur hari libur',
  masa_kerja: 'Masa kerja dalam bulan',
};

/** Nilai komponen pada data gaji karyawan, atau nilai bawaannya bila belum diisi */
export const amountOf = (component, amounts) => Number(amounts[component.source ?? component.key] ?? component.amount ?? 0) || 0;

/** Gaji pokok, dan upah tetap yaitu gaji pokok ditambah semua tunjangan tetap */
export function wageOf(amounts, rules) {
  const fixed = rules.components.filter((c) => c.active && c.fixed && c.method === 'monthly');
  return {
    basic: amountOf(rules.components.find((c) => c.key === 'basicSalary'), amounts),
    fixed: fixed.reduce((sum, c) => sum + amountOf(c, amounts), 0),
  };
}

/** Pembagi upah sehari: 21 untuk 5 hari kerja, 25 untuk 6 hari kerja, kecuali diisi sendiri */
const dailyDivisor = (rules, daysPerWeek) => rules.attendance.divisor || (daysPerWeek >= 6 ? 25 : 21);

/** Hari yang dihitung untuk komponen harian. paid berisi hari kerja yang dijalani, libur = masuk di hari libur. */
const daysFor = (component, paid) => (component.days ?? ['hadir']).reduce((sum, key) => sum + (paid[key] ?? 0), 0);

/**
 * Hitung satu slip gaji.
 * @param input.amounts    nilai gaji karyawan per komponen
 * @param input.details    baris employee_details (PTKP dan kepesertaan BPJS)
 * @param input.summary    baris attendance_summary untuk periode ini
 * @param input.overtime   lembur yang dibayar di periode ini: [{ id, work_date, hours, pattern }]
 * @param input.rules      aturan penggajian yang berlaku pada periode ini (lihat rules.js)
 * @param input.daysPerWeek jumlah hari kerja seminggu
 * @param input.months     masa kerja dalam bulan pada akhir periode
 * @param input.isLastTaxMonth  true untuk Desember atau bulan terakhir bekerja
 * @param input.ytd        { gross, pension, withheld, own, months, regular } dari slip sebelumnya di tahun yang sama
 * @param input.monthsDue  banyaknya bulan gaji yang seharusnya ada tahun ini, termasuk bulan ini
 * @param input.overrides  { income: {}, deductions: {} } nilai yang diubah HR
 */
export function calculatePayslip(input) {
  const { amounts, details, summary: s, overtime = [], rules, daysPerWeek = 5, months = 0, isLastTaxMonth = false, overrides = {} } = input;
  const ytd = { gross: 0, pension: 0, withheld: 0, own: 0, months: 0, regular: null, ...input.ytd };
  const manual = { income: overrides.income ?? {}, deduction: overrides.deductions ?? {} };
  const components = rules.components.filter((c) => c.active);
  const wage = wageOf(amounts, rules);
  const daily = wage.fixed / dailyDivisor(rules, daysPerWeek);
  const notes = [];

  const auto = new Map();
  const put = (key, amount, basis = '') => auto.set(key, { amount: round(amount), basis });
  const lineOf = (c) => {
    const { amount, basis } = auto.get(c.key) ?? { amount: 0, basis: '' };
    const own = manual[c.group][c.key];
    const edited = own != null && round(own) !== amount;
    return { key: c.key, group: c.group, label: c.label, note: c.note, amount: edited ? round(own) : amount, auto: amount, basis: edited ? 'Diisi HR' : basis };
  };
  const amountNow = (key) => {
    const component = components.find((c) => c.key === key);
    return component ? lineOf(component).amount : 0;
  };

  // Masuk atau keluar di tengah periode: komponen bulanan dihitung sesuai hari kerja yang dijalani
  const ratio = s.period_workdays > 0 ? Math.min(1, s.workdays / s.period_workdays) : 1;
  const wholeMonth = ratio < 1 ? `${s.workdays} dari ${s.period_workdays} hari kerja` : 'Sebulan Penuh';
  const paid = s.paid ?? s;
  const ot = summarizeOvertime(overtime, rules.overtime);
  const values = {
    gaji_pokok: wage.basic, upah_tetap: wage.fixed, upah_sehari: daily, hari_kerja: s.workdays, hari_kerja_penuh: s.period_workdays,
    hadir: paid.hadir, setengah_hari: paid.setengah_hari, dinas: paid.dinas, training: paid.training, izin: s.izin, sakit: s.sakit, cuti: s.cuti, alfa: s.alfa,
    telat: s.late_count, menit_telat: s.late_minutes, jam_lembur: ot.weekdayHours + ot.holidayHours, jam_lembur_libur: ot.holidayHours, masa_kerja: months,
  };

  for (const c of components) {
    const value = amountOf(c, amounts);
    if (c.method === 'monthly') put(c.key, c.group === 'income' ? value * ratio : value, wholeMonth);
    else if (c.method === 'daily') put(c.key, value * daysFor(c, paid), `${decimal(daysFor(c, paid))} hari x ${rupiah(value)}`);
    else if (c.method === 'premium') {
      const lost = [...(s.premium_void ?? []), c.void_absent && s.alfa > 0 && 'Alfa', c.void_late && s.late_count > 0 && 'Telat'].filter(Boolean);
      put(c.key, lost.length ? 0 : value * ratio, lost.length ? `Hangus: ${lost.join(', ')}` : wholeMonth);
      if (lost.length && value > 0) notes.push(`${c.label} hangus: ${lost.join(', ')}`);
    } else if (c.method === 'formula') put(c.key, compileFormula(c.formula, Object.keys(FORMULA_NAMES))({ ...values, nilai: value }), c.basis || 'Sesuai Rumus Perusahaan');
  }

  // Lembur
  const regular = components.filter((c) => c.group === 'income' && ['monthly', 'daily', 'premium', 'formula'].includes(c.method)).reduce((sum, c) => sum + lineOf(c).amount, 0);
  const hourly = hourlyWage({ ...wage, total: regular }, rules.overtime);
  const weighed = (hours, weight) => `${decimal(hours)} jam, dihitung ${decimal(weight)} jam x ${rupiah(hourly)}`;
  put('overtime', ot.workday * hourly, weighed(ot.weekdayHours, ot.workday));
  put('holidayWork', ot.holiday * hourly, weighed(ot.holidayHoursFirst, ot.holiday));
  put('holidayOT', ot.extra * hourly, weighed(ot.extraHours, ot.extra));
  const meals = mealCount(ot.weekdayHours + ot.holidayHours, rules.overtime);
  put('otMeal', meals * rules.overtime.meal_amount, `${meals} x ${rupiah(rules.overtime.meal_amount)}`);

  // BPJS: dasar upahnya upah tetap, dengan batas atas dan batas bawah
  const b = rules.bpjs;
  const healthBase = Math.min(Math.max(wage.fixed, b.health_floor ? rules.wage.minimum : 0), b.health_cap || Infinity);
  const pensionBase = Math.min(wage.fixed, b.jp_cap || Infinity);
  const share = (key, enrolled, base, rate) => put(key, enrolled ? percent(base, rate) : 0, `${decimal(rate)}% x ${rupiah(base)}`);
  share('bpjsHealth', details.bpjs_health_enrolled, healthBase, b.health);
  share('bpjsJht', details.bpjs_jht_enrolled, wage.fixed, b.jht);
  share('bpjsJp', details.bpjs_jp_enrolled, pensionBase, b.jp);
  const employer = {
    health: details.bpjs_health_enrolled ? percent(healthBase, b.health_company) : 0,
    jht: details.bpjs_jht_enrolled ? percent(wage.fixed, b.jht_company) : 0,
    jp: details.bpjs_jp_enrolled ? percent(pensionBase, b.jp_company) : 0,
    jkk: details.bpjs_jht_enrolled ? percent(wage.fixed, b.jkk_company) : 0,
    jkm: details.bpjs_jht_enrolled ? percent(wage.fixed, b.jkm_company) : 0,
  };

  // Alfa, izin tidak dibayar, dan telat
  const a = rules.attendance;
  put('absenceDed', a.absence ? daily * s.unpaid_days : 0, `${decimal(s.unpaid_days)} hari x ${rupiah(daily)}`);
  const [late, unit] = { per_minute: [s.late_minutes, 'menit'], per_event: [s.late_count, 'kali'] }[a.late] ?? [0, 'kali'];
  put('lateDed', late * a.late_amount, `${number(late)} ${unit} x ${rupiah(a.late_amount)}`);

  // PPh 21. Penghasilan bruto pajak termasuk premi BPJS Kesehatan, JKK, dan JKM yang dibayar perusahaan.
  const taxed = components.filter((c) => c.group === 'income' && c.tax !== false && c.key !== 'taxAllowance').reduce((sum, c) => sum + lineOf(c).amount, 0);
  const lost = components.filter((c) => c.wage).reduce((sum, c) => sum + lineOf(c).amount, 0);
  const insured = employer.health + employer.jkk + employer.jkm;
  const taxGross = Math.max(0, taxed - lost + insured);
  const pension = amountNow('bpjsJht') + amountNow('bpjsJp');
  const policy = taxPolicy(rules);
  const status = details.ptkp_status;
  let tax = { method: 'manual', tax: 0 };
  if (rules.tax.method === 'auto') {
    // Hitungan setahun hanya benar bila semua slip tahun ini ada di aplikasi. Bila belum, pakai tarif bulanan dan minta HR memeriksa.
    const incomplete = isLastTaxMonth && ytd.months + 1 < (input.monthsDue ?? 0);
    const compute = (gross) => (isLastTaxMonth && !incomplete
      ? finalTax({ gross: ytd.gross + gross, pension: ytd.pension + pension, months: ytd.months + 1, withheld: ytd.withheld }, status, policy)
      : { ...monthlyTax(gross, status, policy), incomplete });
    const allowance = rules.tax.bearer === 'company' ? grossUp(taxGross, compute) : 0;
    put('taxAllowance', allowance, 'Pajak ditanggung perusahaan');
    tax = compute(taxGross + allowance);
  }
  // Batas ditanggung pemerintah dilihat dari penghasilan tetap pada bulan pertama di tahun itu
  const first = ytd.regular ?? regular + insured;
  const government = rules.tax.method === 'auto' && policy.dtp > 0 && first <= policy.dtp;
  // Kelebihan pajak yang dulu dibayar pemerintah tidak dikembalikan ke karyawan
  if (government || ytd.withheld > ytd.own) tax.tax = Math.max(tax.tax, -ytd.own);
  put('pph21', tax.tax, taxBasis(tax));
  const withheld = amountNow('pph21');
  put('taxGovernment', government ? Math.max(0, withheld) : 0, 'Dibayar pemerintah');

  const lines = components.map(lineOf);
  const income = lines.filter((l) => l.group === 'income');
  const deductions = lines.filter((l) => l.group === 'deduction');
  const gross = total(income);
  const totalDeductions = total(deductions);
  const own = withheld - amountNow('taxGovernment');
  return {
    lines, employer, wage, ratio, gross, totalDeductions, net: gross - totalDeductions, notes: notes.join('. '),
    tax: { ...tax, policy: policy.name, status, month_gross: taxGross + amountNow('taxAllowance'), month_pension: pension, regular: first, own },
    overtime: { ...ot, hourly, records: overtime.map(({ id, work_date, hours, pattern }) => ({ id, work_date, hours: Number(hours), pattern })) },
    flags: flagsOf({ wage, rules, ratio, gross: gross - amountNow('taxGovernment'), totalDeductions: totalDeductions - amountNow('taxGovernment'), overtime }),
  };
}

const taxBasis = (t) => ({
  ter: () => `TER ${t.category} ${decimal(t.rate)}% x ${rupiah(t.gross)}`,
  tahunan: () => 'Hitungan Setahun',
  manual: () => '',
}[t.method]());

/** Penjelasan setiap tanda dari flagsOf, disambung setelah 'Upah karyawan ini' atau '3 karyawan' */
export const FLAGS = {
  below_minimum: 'upah tetapnya di bawah upah minimum',
  basic_share: 'gaji pokoknya kurang dari bagian minimal upah tetap',
  deduction_cap: 'potongannya melewati batas sebagian upah',
  overtime_limit: 'lembur hari kerjanya melewati batas jam',
};

/** Hal yang menyimpang dari peraturan. Hanya mengingatkan HR, angkanya tidak diubah. */
function flagsOf({ wage, rules, ratio, gross, totalDeductions, overtime }) {
  const peak = overtimePeaks(overtime);
  const { wage: w, overtime: o } = rules;
  return [
    w.minimum > 0 && wage.fixed > 0 && wage.fixed < w.minimum && 'below_minimum',
    w.basic_share > 0 && wage.basic < wage.fixed * w.basic_share / 100 - 0.5 && 'basic_share',
    w.deduction_cap > 0 && ratio > 0 && totalDeductions > gross * w.deduction_cap / 100 && 'deduction_cap',
    o.limit !== 'off' && ((o.max_day > 0 && peak.day > o.max_day) || (o.max_week > 0 && peak.week > o.max_week)) && 'overtime_limit',
  ].filter(Boolean);
}

/** Baris slip siap tampil. Slip dari versi lama belum menyimpan barisnya, jadi disusun dari angkanya saja. */
export const linesOf = (slip) => (slip.lines?.length ? slip.lines : OFFICIAL.components
  .map((c) => ({ ...c, basis: '', amount: Number((c.group === 'income' ? slip.income : slip.deductions)[c.key]) || 0 })).filter((l) => l.amount));

/** Komponen yang terisi di sekumpulan slip, urut seperti di slip, untuk kolom laporan */
export function columnsOf(slips, group) {
  const found = new Map(slips.flatMap(linesOf).filter((l) => l.group === group).map((l) => [l.key, l.label]));
  const order = OFFICIAL.components.map((c) => c.key);
  return [...found].map(([key, label]) => ({ key, label })).sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
}

/** THR keagamaan: satu bulan upah tetap untuk masa kerja penuh, prorata untuk yang kurang dari itu */
export function calculateThr(amounts, joinDate, holidayDate, rules) {
  const { from_months: from, full_months: full } = rules.thr;
  const months = fullMonths(joinDate, holidayDate);
  return months < from ? 0 : round(wageOf(amounts, rules).fixed * Math.min(full, months) / full);
}

/** Uang kompensasi kontrak (PKWT) yang berakhir: masa kerja dibagi 12, dikali satu bulan upah tetap (PP 35/2021) */
export const contractCompensation = (amounts, joinDate, endDate, rules) => round(wageOf(amounts, rules).fixed * fullMonths(joinDate, endDate) / 12);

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
