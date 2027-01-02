// Tes mesin hitung: jam kerja, struktur organisasi, pengaturan libur, aturan penggajian, lembur, PPh 21, dan slip gaji.
// Jalankan dengan: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterPlan, changedDates, planDates, planWhen } from '../assets/js/domain/day-plan.js';
import { buildUnits, nameAt, topUnits } from '../assets/js/domain/units.js';
import { buildDays, describeDay, groupDays, halfDay } from '../assets/js/domain/workday.js';
import { compileFormula } from '../assets/js/domain/formula.js';
import { people, signed } from '../assets/js/domain/identity.js';
import { overtimePeaks, summarizeOvertime, tiersText, weighOvertime } from '../assets/js/domain/overtime.js';
import { finalTax, monthlyTax, progressiveTax, ptkpAmount } from '../assets/js/domain/tax.js';
import { calculatePayslip, calculateThr, columnsOf, FORMULA_NAMES, linesOf, monthsDue, periodRange } from '../assets/js/domain/payroll.js';
import { completeRules, isCustom, OFFICIAL, TAX_POLICIES } from '../assets/js/domain/rules.js';
import { inWords } from '../assets/js/domain/words.js';
import { endOfDay, localOf, minuteOf, syncClock } from '../assets/js/core/clock.js';
import { asDate, eachDay, shiftMonths } from '../assets/js/core/date.js';
import { html, withLinks } from '../assets/js/core/dom.js';
import { dateFull, dateLong, dateShort, dateTime, dayMonth, decimal, listed, monthLong, number, rupiah, timeOf } from '../assets/js/core/format.js';
import { HOLIDAY_RULE, holidayRule } from '../assets/js/domain/status.js';

// Jadwal bawaan: Senin-Kamis pulang 17.00, Jumat istirahat 11.45 dan pulang 17.15
const NORMAL = { work_start: '08:00:00', lunch_start: '12:00:00', lunch_end: '13:00:00', work_end: '17:00:00' };
const FRIDAY = { ...NORMAL, lunch_start: '11:45:00', work_end: '17:15:00' };
const SCHEDULE = { water_breaks: ['09:45:00', '15:45:00'], water_break_minutes: 15, days: { 1: NORMAL, 2: NORMAL, 3: NORMAL, 4: NORMAL, 5: FRIDAY } };
const week = buildDays(SCHEDULE);

const AMOUNTS = { basic_salary: 3000000, position_allowance: 200000, performance: 0, housing: 0, meal: 15000, attendance_premium: 100000, service: 0 };
const DETAILS = { ptkp_status: 'TK/0', bpjs_health_enrolled: true, bpjs_jht_enrolled: true, bpjs_jp_enrolled: true };
const DAYS = { hadir: 22, setengah_hari: 0, dinas: 0, training: 0, libur: 0 };
const SUMMARY = { ...DAYS, paid: DAYS, workdays: 22, period_workdays: 22, izin: 0, sakit: 0, cuti: 0, alfa: 0, unpaid_days: 0, late_count: 0, late_minutes: 0, premium_void: [] };
const workday = (hours, work_date = '2026-12-01') => ({ id: work_date, work_date, hours, pattern: 'workday' });
const holiday = (hours, work_date = '2026-12-05') => ({ id: work_date, work_date, hours, pattern: 'holiday5' });
/** Aturan resmi dengan beberapa bagian diganti */
const rulesWith = (changes = {}) => completeRules(Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, Array.isArray(value) ? value : { ...OFFICIAL[key], ...value }])));
const slip = (extra = {}) => calculatePayslip({ amounts: AMOUNTS, details: DETAILS, summary: SUMMARY, rules: OFFICIAL, ...extra });
const line = (result, key) => result.lines.find((l) => l.key === key);
const amount = (result, key) => line(result, key).amount;
const component = (key, changes) => OFFICIAL.components.map((c) => (c.key === key ? { ...c, ...changes } : c));

test('hari kerja terbagi oleh water break dan istirahat', () => {
  const day = week[1];
  assert.deepEqual(day.segments.map((s) => `${s.kind} ${s.start}-${s.end}`), [
    'work 480-585', 'water 585-600', 'work 600-720', 'lunch 720-780', 'work 780-945', 'water 945-960', 'work 960-1020',
  ]);
});

test('Jumat istirahat 11.45 dan pulang 17.15, tetap 8 jam', () => {
  assert.deepEqual(week[5].segments.map((s) => `${s.kind} ${s.start}-${s.end}`), [
    'work 480-585', 'water 585-600', 'work 600-705', 'lunch 705-780', 'work 780-945', 'water 945-960', 'work 960-1035',
  ]);
  assert.equal(week[1].work, 480);
  assert.equal(week[5].work, 480);
  assert.equal(describeDay(week[5], 660), 'Jam kerja. Istirahat pukul 11.45, 45 menit lagi.');
  assert.deepEqual(halfDay(week[5]), { leave: 705, resume: 780 });
  assert.deepEqual([week[1].from, week[1].to], [week[5].from, week[5].to]);
});

test('hari yang jamnya sama digabung, water break di luar jam kerja dilewati', () => {
  assert.deepEqual(groupDays(week).map((g) => g.label), ['Senin - Kamis', 'Jumat']);
  const fasting = { work_start: '07:30', lunch_start: '12:00', lunch_end: '12:30', work_end: '15:30' };
  const half = { work_start: '08:00', lunch_start: null, lunch_end: null, work_end: '12:00' };
  const days = buildDays({ ...SCHEDULE, days: { 1: fasting, 3: fasting, 6: half } });
  assert.deepEqual(groupDays(days).map((g) => g.label), ['Senin', 'Rabu', 'Sabtu']);
  assert.deepEqual(days[1].segments.map((s) => s.kind), ['work', 'water', 'work', 'lunch', 'work']);
  assert.equal(days[6].work, 240);
  assert.deepEqual(halfDay(days[6]), { leave: 600, resume: 600 });
});

test('kalimat keadaan mengikuti jam', () => {
  const day = week[1];
  assert.equal(describeDay(day, 472), 'Jam kerja mulai pukul 08.00, 8 menit lagi.');
  assert.equal(describeDay(day, 522), 'Jam kerja. Water break pukul 09.45, 1 jam 3 menit lagi.');
  assert.equal(describeDay(day, 590), 'Water break sampai 10.00, sisa 10 menit.');
  assert.equal(describeDay(day, 738), 'Istirahat sampai 13.00, sisa 42 menit.');
  assert.equal(describeDay(day, 990), 'Jam kerja. Pulang pukul 17.00, 30 menit lagi.');
  assert.equal(describeDay(day, 1020), 'Jam kerja selesai pukul 17.00.');
  assert.equal(describeDay(day, 600, { name: 'Hari Buruh Internasional' }), 'Libur: Hari Buruh Internasional.');
});

test('aturan awal di setup.sql sama dengan angka resmi di aplikasi', () => {
  const sql = readFileSync(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
  assert.deepEqual(JSON.parse(sql.match(/\$json\$([\s\S]*?)\$json\$/)[1]), OFFICIAL);
});

test('aturan yang belum lengkap diisi angka resmi, nilai sendiri dipertahankan', () => {
  const rules = completeRules({ bpjs: { jkk_company: 0.54 }, components: [{ key: 'meal', label: 'Uang Makan', group: 'income', active: true, method: 'monthly', source: 'meal' }] });
  assert.equal(rules.bpjs.jkk_company, 0.54);
  assert.equal(rules.bpjs.health, 1);
  assert.equal(rules.components.length, OFFICIAL.components.length);
  assert.equal(rules.components[0].label, 'Uang Makan');
  assert.deepEqual([isCustom(rules, 'bpjs.jkk_company'), isCustom(rules, 'bpjs.health')], [true, false]);
});

test('lembur hari kerja: jam pertama 1,5 kali lalu 2 kali', () => {
  const weight = (hours, rules = OFFICIAL.overtime) => summarizeOvertime([workday(hours)], rules).workday;
  assert.deepEqual([weight(0.5), weight(1), weight(2.5)], [0.75, 1.5, 4.5]);
  assert.equal(weight(1.9, { ...OFFICIAL.overtime, step: 30 }), 2.5);
  assert.equal(tiersText(OFFICIAL.overtime.workday), '1 jam pertama 1,5 kali, sisanya 2 kali');
});

test('lembur hari libur berjenjang menurut jumlah hari kerja seminggu', () => {
  const weigh = (hours, pattern) => Object.values(weighOvertime(hours, pattern, OFFICIAL.overtime));
  assert.deepEqual(weigh(8, 'holiday5'), [8, 16, 8, 0, 0]);
  assert.deepEqual(weigh(10, 'holiday5'), [10, 16, 8, 7, 2]);
  assert.deepEqual(weigh(9, 'holiday6'), [9, 14, 7, 7, 2]);
  assert.deepEqual(weigh(7, 'holiday6_short'), [7, 10, 5, 7, 2]);
});

test('puncak lembur per hari dan per minggu hanya menghitung hari kerja', () => {
  const records = [workday(3, '2026-12-01'), workday(2, '2026-12-01'), workday(4, '2026-12-04'), workday(1, '2026-12-07'), holiday(8, '2026-12-05')];
  assert.deepEqual(overtimePeaks(records), { day: 5, week: 9 });
});

test('PPh 21 bulanan memakai TER sesuai PTKP', () => {
  const [policy] = TAX_POLICIES;
  assert.equal(monthlyTax(5400000, 'TK/0', policy).tax, 0);
  assert.equal(monthlyTax(10000000, 'TK/0', policy).tax, 200000);
  assert.equal(monthlyTax(12000000, 'K/1', policy).tax, 360000);
  assert.equal(monthlyTax(10000000, 'K/3', policy).tax, 150000);
  assert.equal(monthlyTax(2e9, 'K/3', policy).rate, 34);
});

test('PPh 21 Desember: contoh resmi DJP (gaji 10 juta, iuran pensiun 100 ribu, TK/0)', () => {
  const result = finalTax({ gross: 120000000, pension: 1200000, months: 12, withheld: 2200000 }, 'TK/0', TAX_POLICIES[0]);
  assert.equal(result.taxable, 58800000);
  assert.equal(result.annual, 2940000);
  assert.equal(result.tax, 740000);
});

test('PTKP dan tarif progresif Pasal 17', () => {
  const [{ ptkp, brackets }] = TAX_POLICIES;
  assert.equal(ptkpAmount('TK/0', ptkp), 54000000);
  assert.equal(ptkpAmount('K/3', ptkp), 72000000);
  assert.equal(progressiveTax(60000000, brackets), 3000000);
  assert.equal(progressiveTax(300000000, brackets), 3000000 + 28500000 + 12500000);
});

test('slip berisi hasil akhir: uang makan 22 hari x Rp15.000', () => {
  const result = slip({ overtime: [workday(2, '2026-12-01'), workday(2, '2026-12-03'), holiday(4, '2026-12-05'), holiday(4, '2026-12-12')] });
  assert.equal(amount(result, 'meal'), 330000);
  assert.equal(line(result, 'meal').basis, '22 hari x Rp15.000');
  assert.deepEqual(['overtime', 'holidayWork', 'holidayOT', 'otMeal'].map((key) => amount(result, key)), [129480, 295954, 0, 90000]);
  assert.match(line(result, 'overtime').basis, /^4 jam, dihitung 7 jam x Rp18\.497$/);
  assert.deepEqual(['bpjsHealth', 'bpjsJht', 'bpjsJp', 'pph21'].map((key) => amount(result, key)), [32000, 64000, 32000, 0]);
  assert.deepEqual([result.gross, result.totalDeductions, result.net], [4145434, 128000, 4017434]);
  assert.equal(result.lines.reduce((t, l) => t + (l.group === 'income' ? l.amount : -l.amount), 0), result.net);
});

test('sakit, cuti, dan alfa menggugurkan premi; alfa juga memotong gaji', () => {
  const sick = slip({ summary: { ...SUMMARY, premium_void: ['Sakit'] } });
  assert.equal(amount(sick, 'attendance'), 0);
  assert.match(sick.notes, /hangus: Sakit/);
  const absent = { ...SUMMARY, alfa: 2, unpaid_days: 2 };
  assert.equal(amount(slip({ summary: absent }), 'attendance'), 0);
  assert.equal(amount(slip({ summary: absent }), 'absenceDed'), Math.round(3200000 / 21 * 2));
  assert.equal(amount(slip({ summary: absent, daysPerWeek: 6 }), 'absenceDed'), Math.round(3200000 / 25 * 2));
  assert.equal(amount(slip({ summary: absent, rules: rulesWith({ attendance: { absence: false } }) }), 'absenceDed'), 0);
  assert.equal(amount(slip({ summary: absent, rules: rulesWith({ components: component('attendance', { void_absent: false }) }) }), 'attendance'), 100000);
});

test('potongan telat per menit dan per kejadian', () => {
  const summary = { ...SUMMARY, late_count: 3, late_minutes: 40 };
  assert.equal(amount(slip({ summary }), 'lateDed'), 0);
  assert.equal(amount(slip({ summary, rules: rulesWith({ attendance: { late: 'per_minute', late_amount: 500 } }) }), 'lateDed'), 20000);
  assert.equal(amount(slip({ summary, rules: rulesWith({ attendance: { late: 'per_event', late_amount: 10000 } }) }), 'lateDed'), 30000);
});

test('iuran BPJS mengikuti batas atas dan upah minimum', () => {
  const high = slip({ amounts: { ...AMOUNTS, basic_salary: 20000000 } });
  assert.deepEqual(['bpjsHealth', 'bpjsJp', 'bpjsJht'].map((key) => amount(high, key)), [120000, 110863, 404000]);
  const low = slip({ amounts: { ...AMOUNTS, basic_salary: 2000000, position_allowance: 0 } });
  assert.deepEqual([amount(low, 'bpjsHealth'), amount(low, 'bpjsJht')], [31819, 40000]);
  assert.equal(line(low, 'bpjsHealth').basis, '1% x Rp3.181.908');
});

test('masuk di tengah bulan dihitung sesuai hari kerja yang dijalani', () => {
  const result = slip({ summary: { ...SUMMARY, workdays: 11, paid: { ...DAYS, hadir: 11 } } });
  assert.equal(amount(result, 'basicSalary'), 1500000);
  assert.equal(line(result, 'basicSalary').basis, '11 dari 22 hari kerja');
  assert.equal(amount(result, 'meal'), 165000);
});

test('nilai yang diubah HR dipakai, sisanya tetap otomatis', () => {
  const result = slip({ overrides: { income: { bonus: 500000 }, deductions: { pph21: 1000 } } });
  assert.deepEqual([line(result, 'bonus').amount, line(result, 'bonus').auto, line(result, 'bonus').basis], [500000, 0, 'Diisi HR']);
  assert.equal(amount(result, 'pph21'), 1000);
  assert.equal(amount(result, 'bpjsHealth'), 32000);
});

test('reimbursement tidak kena pajak', () => {
  const amounts = { ...AMOUNTS, basic_salary: 9000000 };
  const base = slip({ amounts });
  const paid = slip({ amounts, overrides: { income: { reimbursement: 5000000 } } });
  assert.equal(amount(paid, 'pph21'), amount(base, 'pph21'));
  assert.equal(paid.net, base.net + 5000000);
});

test('komponen buatan sendiri dan rumusnya ikut dihitung', () => {
  const extra = { group: 'income', active: true, tax: true, note: '' };
  const rules = rulesWith({ components: [...OFFICIAL.components, { ...extra, key: 'x_transport', label: 'Transport', method: 'formula', formula: 'nilai * min(hadir; 20)', amount: 10000 }, { ...extra, key: 'x_pulsa', label: 'Pulsa', method: 'monthly', amount: 50000 }] });
  const result = slip({ rules, amounts: { ...AMOUNTS, x_transport: 12000 } });
  assert.deepEqual([amount(result, 'x_transport'), amount(result, 'x_pulsa')], [240000, 50000]);
  const columns = columnsOf([{ lines: result.lines.filter((l) => l.amount) }], 'income').map((c) => c.label);
  assert.deepEqual(columns, ['Basic Salary', 'Position Allow.', 'Meal Allow.', 'Attendance', 'Transport', 'Pulsa']);
});

test('rumus: urutan hitung, persen, syarat, dan pesan salah', () => {
  const run = (text, values = {}) => compileFormula(text, Object.keys(FORMULA_NAMES))(values);
  assert.equal(run('2 + 3 * 4'), 14);
  assert.equal(run('upah_tetap * 2,5%', { upah_tetap: 3200000 }), 80000);
  assert.equal(run('1.500.000 / 2'), 750000);
  assert.equal(run('bulat_bawah(17.850; 1.000)'), 17000);
  assert.equal(run('jika(masa_kerja >= 12 dan alfa = 0; 100000; 0)', { masa_kerja: 18 }), 100000);
  assert.equal(run('nilai / alfa', { nilai: 10 }), 0);
  assert.throws(() => run('gaji * 2'), /"gaji" tidak dikenal/);
  assert.throws(() => run('2 *'), /belum selesai/);
  assert.throws(() => run('min(2; 3'), /Kurang tanda "\)"/);
  assert.throws(() => run('constructor'), /tidak dikenal/);
});

test('hal yang menyimpang dari peraturan ditandai', () => {
  assert.deepEqual(slip().flags, []);
  assert.deepEqual(slip({ amounts: { ...AMOUNTS, basic_salary: 2800000 } }).flags, ['below_minimum']);
  assert.deepEqual(slip({ amounts: { ...AMOUNTS, basic_salary: 3200000, position_allowance: 2000000 } }).flags, ['basic_share']);
  assert.deepEqual(slip({ overrides: { deductions: { otherDed: 2500000 } } }).flags, ['deduction_cap']);
  assert.deepEqual(slip({ overtime: [workday(5)] }).flags, ['overtime_limit']);
  assert.deepEqual(slip({ overtime: [workday(5)], rules: rulesWith({ overtime: { limit: 'off' } }) }).flags, []);
});

test('pajak ditanggung perusahaan: gaji bersih tidak berkurang', () => {
  const amounts = { ...AMOUNTS, basic_salary: 9800000, meal: 0, attendance_premium: 0 };
  const result = slip({ amounts, rules: rulesWith({ tax: { bearer: 'company' } }) });
  const none = slip({ amounts, rules: rulesWith({ tax: { method: 'manual' } }) });
  assert.ok(amount(result, 'pph21') > 0);
  assert.ok(Math.abs(amount(result, 'taxAllowance') - amount(result, 'pph21')) <= 1);
  assert.ok(Math.abs(result.net - none.net) <= 1);
});

test('kebijakan 2027: pajak ditanggung pemerintah sampai bruto 10 juta', () => {
  const rules = rulesWith({ tax: { policy: 'dtp2027' } });
  const amounts = (basic) => ({ ...AMOUNTS, basic_salary: basic, position_allowance: 0, meal: 0, attendance_premium: 0 });
  const old = slip({ amounts: amounts(8000000) });
  const now = slip({ amounts: amounts(8000000), rules });
  assert.ok(amount(old, 'pph21') > 0);
  assert.equal(amount(now, 'taxGovernment'), amount(now, 'pph21'));
  assert.equal(now.net, old.net + amount(old, 'pph21'));
  const above = slip({ amounts: amounts(11000000), rules });
  assert.equal(amount(above, 'taxGovernment'), 0);
});

test('Desember memperhitungkan pajak yang sudah dipotong', () => {
  const amounts = { ...AMOUNTS, basic_salary: 9800000, meal: 0, attendance_premium: 0 };
  const month = slip({ amounts });
  const withheld = amount(month, 'pph21') * 11;
  const ytd = { gross: month.tax.month_gross * 11, pension: month.tax.month_pension * 11, withheld, own: withheld, months: 11 };
  const december = slip({ amounts, ytd, isLastTaxMonth: true });
  assert.equal(december.tax.method, 'tahunan');
  assert.equal(amount(december, 'pph21'), december.tax.annual - withheld);
});

test('Desember memakai tarif bulanan bila slip tahun ini belum lengkap', () => {
  const amounts = { ...AMOUNTS, basic_salary: 9800000 };
  const december = slip({ amounts, isLastTaxMonth: true, monthsDue: 12 });
  assert.equal(december.tax.method, 'ter');
  assert.equal(december.tax.incomplete, true);
  assert.equal(amount(december, 'pph21'), amount(slip({ amounts }), 'pph21'));
  assert.equal(slip({ amounts, isLastTaxMonth: true, monthsDue: 1 }).tax.method, 'tahunan');
});

test('slip versi lama tetap bisa dibaca', () => {
  const old = { lines: [], income: { basicSalary: 3000000, meal: 15000 }, deductions: { bpjsHealth: 32000 } };
  assert.deepEqual(linesOf(old).map((l) => [l.label, l.amount]), [['Basic Salary', 3000000], ['Meal Allow.', 15000], ['BPJS Health', 32000]]);
});

test('terbilang dan tanda tangan', () => {
  assert.equal(inWords(4017434), 'empat juta tujuh belas ribu empat ratus tiga puluh empat');
  assert.deepEqual([inWords(0), inWords(1100), inWords(11000)], ['nol', 'seribu seratus', 'sebelas ribu']);
  assert.equal(signed({ name: 'Sari', title: 'HR', at: '2026-12-27T08:11:00Z' }), 'Sari, HR, 27 Des 2026, 15.11');
  assert.equal(people([{ name: 'A', title: 'HR' }, { name: 'B', title: 'Atasan Exim' }]), 'A (HR) atau B (Atasan Exim)');
  assert.equal(people([{ name: 'A', title: 'HR' }, { name: 'B', title: 'Atasan Exim' }], 'all'), 'A (HR) dan B (Atasan Exim)');
  assert.equal(people([{ name: 'C', title: 'Planner, PPIC' }]), 'C (Planner, PPIC)');
});

test('jumlah bulan gaji dalam setahun', () => {
  assert.equal(monthsDue('2027-12-01', '2024-06-01', 0), 12);
  assert.equal(monthsDue('2027-12-01', '2027-06-14', 0), 7);
  assert.equal(monthsDue('2027-12-01', '2027-11-28', 25), 1);
  assert.equal(monthsDue('2027-12-01', '2027-11-20', 25), 2);
});

test('THR penuh dan prorata', () => {
  const thr = (joined, rules = OFFICIAL) => calculateThr(AMOUNTS, joined, '2027-03-10', rules);
  assert.deepEqual([thr('2024-06-01'), thr('2026-09-10'), thr('2027-02-20')], [3200000, 1600000, 0]);
  assert.equal(thr('2026-09-10', rulesWith({ thr: { full_months: 6 } })), 3200000);
});

test('rentang periode gaji', () => {
  assert.deepEqual(periodRange('2027-02', 0), { start: '2027-02-01', end: '2027-02-28' });
  assert.deepEqual(periodRange('2027-01', 25), { start: '2026-12-26', end: '2027-01-25' });
});

test('hak cuti mulai di tanggal yang sama, atau di akhir bulan yang lebih pendek', () => {
  assert.equal(shiftMonths('2026-07-01', 12), '2027-07-01');
  assert.equal(shiftMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(shiftMonths('2027-08-31', 6), '2028-02-29');
  assert.equal(shiftMonths('2026-12-14', 0), '2026-12-14');
});

test('tanggal, jam, dan angka ditulis sama dengan format resmi Indonesia', () => {
  const intl = (options) => new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', ...options });
  const written = [
    [dateLong, intl({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })], [dateShort, intl({ day: 'numeric', month: 'short', year: 'numeric' })],
    [dateFull, intl({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })], [dayMonth, intl({ weekday: 'short', day: 'numeric', month: 'short' })], [monthLong, intl({ month: 'long', year: 'numeric' })],
  ];
  for (const date of eachDay('2026-12-01', '2028-03-31')) for (const [write, official] of written) assert.equal(write(date), official.format(asDate(date)));
  const amounts = [0, 1, 999, 1000, 15000, 3181908, 1234567890, 0.5, 2.5, 7.25, 0.125, 1.115, 1234.567, 19653.2, -5000, -7.5];
  for (const n of amounts) {
    assert.equal(number(n), new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(n));
    assert.equal(decimal(n), new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n));
  }
  assert.deepEqual([rupiah(330000), rupiah(-5000), rupiah(null)], ['Rp330.000', '-Rp5.000', 'Rp0']);
  assert.deepEqual([listed(['Senin']), listed(['Senin', 'Rabu']), listed(['Senin', 'Rabu', 'Jumat'])], ['Senin', 'Senin dan Rabu', 'Senin, Rabu, dan Jumat']);
});

test('jam mengikuti zona waktu perusahaan, bukan zona perangkat', () => {
  const at = '2026-12-31T22:30:15.500Z';
  for (const [zone, time] of [['Asia/Jakarta', '05.30'], ['Asia/Makassar', '06.30'], ['Asia/Jayapura', '07.30']]) {
    syncClock(0, zone);
    assert.equal(timeOf(at), time);
    assert.equal(dateTime(at), `1 Jan 2027, ${time}`);
    assert.equal(localOf(at).slice(0, 19).replace('T', ' '), new Date(at).toLocaleString('sv-SE', { timeZone: zone }));
    assert.equal(localOf(endOfDay('2027-01-06')).slice(0, 19), '2027-01-06T23:59:59');
  }
  syncClock(0, 'Asia/Jakarta');
  assert.equal(minuteOf(at), 330.25);
  assert.equal(timeOf(null), '-');
});

test('struktur organisasi: isi unit langsung di bawah induknya', () => {
  const units = buildUnits([
    { id: 'log', name: 'Logistics', level: 2, parent_id: 'man' }, { id: 'scf', name: 'SCF', level: 2, parent_id: 'pro' }, { id: 'mol', name: 'Molded', level: 3, parent_id: 'scf' },
    { id: 'man', name: 'Management', level: 1, parent_id: null }, { id: 'pro', name: 'Production', level: 1, parent_id: null }, { id: 'edm', name: 'EDM', level: 3, parent_id: 'scf' },
  ]);
  assert.deepEqual([...units.values()].map((u) => [u.name, u.depth]), [['Management', 0], ['Logistics', 1], ['Production', 0], ['SCF', 1], ['Molded', 2], ['EDM', 2]]);
  assert.deepEqual(units.get('mol').names, ['Production', 'SCF', 'Molded']);
  assert.deepEqual([1, 2, 3].map((level) => nameAt(units, 'mol', level)), ['Production', 'SCF', 'Molded']);
  assert.equal(nameAt(units, 'log', 3), '');
  assert.equal(nameAt(units, null, 1), '');
  assert.deepEqual(topUnits(units, new Set(['scf', 'mol', 'edm', 'log'])).map((u) => u.name), ['Logistics', 'SCF']);
});

test('pengaturan libur: tanggal yang terpilih dan yang benar-benar berubah', () => {
  const workday = (date) => ![0, 6].includes(new Date(date).getUTCDay());
  const plan = { start_date: '2027-01-04', end_date: '2027-01-17', weekdays: [], effect: 'libur' };
  assert.equal(planDates(plan).length, 14);
  assert.equal(changedDates(plan, workday).length, 10);
  const saturdays = { ...plan, weekdays: [6], effect: 'masuk' };
  assert.deepEqual(changedDates(saturdays, workday), ['2027-01-09', '2027-01-16']);
  assert.equal(changedDates({ ...saturdays, effect: 'libur' }, workday).length, 0);
  assert.equal(planDates({ ...plan, end_date: '2027-01-03' }).length, 0);
  assert.match(planWhen({ ...plan, weekdays: [1, 3, 5] }), /^Setiap Senin, Rabu, dan Jumat, 4 - 17 Jan 2027$/);
});

test('pengaturan libur: sisa cuti dan hari yang tidak tertutup saldo', () => {
  assert.deepEqual(afterPlan({ remaining: 5, eligible_from: '2026-01-01' }, 3, '2027-01-11'), { left: 5, short: 0, waiting: false });
  assert.deepEqual(afterPlan({ remaining: 1, eligible_from: '2026-01-01' }, 3, '2027-01-11'), { left: 1, short: 2, waiting: false });
  assert.deepEqual(afterPlan({ remaining: 12, eligible_from: '2027-06-01' }, 2, '2027-01-11'), { left: 0, short: 2, waiting: true });
});

test('aturan cuti bersama terbaca kembali dari data yang disimpan', () => {
  for (const [key, rule] of Object.entries(HOLIDAY_RULE)) assert.equal(holidayRule(rule), key);
});

test('tulisan pengguna: alamat web jadi tautan, kode HTML tetap jadi teks', () => {
  const show = (text) => String(html`${withLinks(text)}`);
  assert.match(show('Lihat https://ddi.co.id/a?b=1.'), /^Lihat <a href="https:\/\/ddi\.co\.id\/a\?b=1"[^>]*>https:\/\/ddi\.co\.id\/a\?b=1<\/a>\.$/);
  assert.equal(show('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(show('javascript:alert(1)'), 'javascript:alert(1)');
  assert.doesNotMatch(show('https://a.id/"onclick="x'), /onclick="x"/);
});
