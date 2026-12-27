// Tes mesin hitung: jam kerja, lembur, PPh 21, dan slip gaji.
// Jalankan dengan: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDays, describeDay, groupDays, halfDay } from '../assets/js/domain/workday.js';
import { overtimeValue, summarizeOvertime } from '../assets/js/domain/overtime.js';
import { finalTax, monthlyTax, progressiveTax, ptkpAmount } from '../assets/js/domain/tax.js';
import { calculatePayslip, calculateThr, monthsDue, periodRange } from '../assets/js/domain/payroll.js';
import { shiftMonths } from '../assets/js/core/date.js';
import { html, withLinks } from '../assets/js/core/dom.js';
import { HOLIDAY_RULE, holidayRule } from '../assets/js/domain/status.js';

// Jadwal bawaan: Senin-Kamis pulang 17.00, Jumat istirahat 11.45 dan pulang 17.15
const NORMAL = { work_start: '08:00:00', lunch_start: '12:00:00', lunch_end: '13:00:00', work_end: '17:00:00' };
const FRIDAY = { ...NORMAL, lunch_start: '11:45:00', work_end: '17:15:00' };
const SCHEDULE = { water_breaks: ['09:45:00', '15:45:00'], water_break_minutes: 15, days: { 1: NORMAL, 2: NORMAL, 3: NORMAL, 4: NORMAL, 5: FRIDAY } };
const week = buildDays(SCHEDULE);
const POLICY = {
  overtime_base: 'basic', overtime_divisor: 173, overtime_holiday: 'flat', overtime_meal_amount: 15000, overtime_meal_hours: 2,
  premium_void_absent: true, premium_void_late: false, absence_deduction: true, daily_divisor: 21, late_deduction: 'none', late_deduction_amount: 0,
  bpjs_health_rate: 1, bpjs_health_company: 4, bpjs_health_cap: 12000000, bpjs_jht_rate: 2, bpjs_jht_company: 3.7,
  bpjs_jp_rate: 1, bpjs_jp_company: 2, bpjs_jp_cap: 11086300, bpjs_jkk_company: 0.24, bpjs_jkm_company: 0.3, tax_method: 'ter',
};
const SALARY = { basic_salary: 3000000, position_allowance: 200000, performance: 0, housing: 0, meal: 330000, attendance_premium: 100000, service: 0 };
const DETAILS = { ptkp_status: 'TK/0', bpjs_health_enrolled: true, bpjs_jht_enrolled: true, bpjs_jp_enrolled: true };
const SUMMARY = { workdays: 21, period_workdays: 21, alfa: 0, unpaid_days: 0, late_count: 0, late_minutes: 0, premium_void: [] };
const slip = (extra = {}) => calculatePayslip({ salary: SALARY, details: DETAILS, summary: SUMMARY, policy: POLICY, ...extra });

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

test('lembur hari kerja: jam pertama 1,5x lalu 2x', () => {
  assert.equal(overtimeValue(1, 'weekday', 100, POLICY).overtime, 150);
  assert.equal(overtimeValue(2.5, 'weekday', 100, POLICY).overtime, 450);
  assert.equal(overtimeValue(0.5, 'weekday', 100, POLICY).overtime, 75);
});

test('lembur hari libur: skema flat dan berjenjang', () => {
  const tiered = { ...POLICY, overtime_holiday: 'tiered' };
  assert.deepEqual(overtimeValue(8, 'holiday', 100, POLICY), { overtime: 0, holidayWork: 1600, holidayOT: 0 });
  assert.deepEqual(overtimeValue(10, 'holiday', 100, POLICY), { overtime: 0, holidayWork: 1600, holidayOT: 400 });
  assert.deepEqual(overtimeValue(10, 'holiday', 100, tiered), { overtime: 0, holidayWork: 1600, holidayOT: 700 });
  assert.deepEqual(overtimeValue(9, 'holiday', 100, tiered, 6), { overtime: 0, holidayWork: 1400, holidayOT: 700 });
});

test('uang makan lembur dihitung dari akumulasi jam', () => {
  const total = summarizeOvertime([{ hours: 2.5, day_type: 'weekday' }, { hours: 2, day_type: 'holiday' }], SALARY, POLICY);
  assert.equal(total.meal, 30000);
  assert.equal(Math.round(total.overtime), 78035);
  assert.equal(Math.round(total.holidayWork), 69364);
});

test('PPh 21 bulanan memakai TER sesuai PTKP', () => {
  assert.equal(monthlyTax(5400000, 'TK/0').tax, 0);
  assert.equal(monthlyTax(10000000, 'TK/0').tax, 200000);
  assert.equal(monthlyTax(12000000, 'K/1').tax, 360000);
  assert.equal(monthlyTax(10000000, 'K/3').tax, 150000);
  assert.equal(monthlyTax(2e9, 'K/3').rate, 34);
});

test('PPh 21 Desember: contoh resmi DJP (gaji 10 juta, iuran pensiun 100 ribu, TK/0)', () => {
  const result = finalTax({ gross: 120000000, pension: 1200000, months: 12, withheld: 2200000 }, 'TK/0');
  assert.equal(result.taxable, 58800000);
  assert.equal(result.annual, 2940000);
  assert.equal(result.tax, 740000);
});

test('PTKP dan tarif progresif Pasal 17', () => {
  assert.equal(ptkpAmount('TK/0'), 54000000);
  assert.equal(ptkpAmount('K/3'), 72000000);
  assert.equal(progressiveTax(60000000), 3000000);
  assert.equal(progressiveTax(300000000), 3000000 + 28500000 + 12500000);
});

test('slip gaji lengkap', () => {
  const overtime = [{ id: 'a', hours: 2.5, day_type: 'weekday' }, { id: 'b', hours: 2, day_type: 'holiday' }];
  const result = slip({ overtime });
  assert.equal(result.gross, 3000000 + 200000 + 330000 + 100000 + 78035 + 69364 + 30000);
  assert.deepEqual([result.deductions.bpjsHealth, result.deductions.bpjsJht, result.deductions.bpjsJp, result.deductions.pph21], [32000, 64000, 32000, 0]);
  assert.equal(result.net, result.gross - 128000);
});

test('sakit, cuti, dan alfa menggugurkan premi; alfa juga memotong gaji', () => {
  assert.equal(slip({ summary: { ...SUMMARY, premium_void: ['Sakit'] } }).income.attendance, 0);
  const absent = slip({ summary: { ...SUMMARY, alfa: 2, unpaid_days: 2 } });
  assert.equal(absent.income.attendance, 0);
  assert.equal(absent.deductions.absenceDed, Math.round(3200000 / 21 * 2));
  assert.equal(slip({ summary: { ...SUMMARY, alfa: 1, unpaid_days: 1 }, policy: { ...POLICY, absence_deduction: false } }).deductions.absenceDed, 0);
});

test('potongan telat per menit dan per kejadian', () => {
  const summary = { ...SUMMARY, late_count: 3, late_minutes: 40 };
  assert.equal(slip({ summary }).deductions.lateDed, 0);
  assert.equal(slip({ summary, policy: { ...POLICY, late_deduction: 'per_minute', late_deduction_amount: 500 } }).deductions.lateDed, 20000);
  assert.equal(slip({ summary, policy: { ...POLICY, late_deduction: 'per_event', late_deduction_amount: 10000 } }).deductions.lateDed, 30000);
});

test('iuran BPJS mengikuti batas upah', () => {
  const result = slip({ salary: { ...SALARY, basic_salary: 20000000 } });
  assert.equal(result.deductions.bpjsHealth, 120000);
  assert.equal(result.deductions.bpjsJp, 110863);
  assert.equal(result.deductions.bpjsJht, 404000);
});

test('masuk di tengah bulan dihitung prorata', () => {
  const result = slip({ summary: { ...SUMMARY, workdays: 7 } });
  assert.equal(result.income.basicSalary, 1000000);
  assert.match(result.notes, /Prorata 7 dari 21/);
});

test('nilai yang diubah HR dipakai, sisanya tetap otomatis', () => {
  const result = slip({ overrides: { income: { bonus: 500000 }, deductions: { pph21: 1000 } } });
  assert.equal(result.income.bonus, 500000);
  assert.equal(result.deductions.pph21, 1000);
  assert.equal(result.auto.deductions.bpjsHealth, 32000);
});

test('reimbursement tidak kena pajak', () => {
  const base = slip({ salary: { ...SALARY, basic_salary: 9000000 } });
  const paid = slip({ salary: { ...SALARY, basic_salary: 9000000 }, overrides: { income: { reimbursement: 5000000 } } });
  assert.equal(paid.deductions.pph21, base.deductions.pph21);
  assert.equal(paid.net, base.net + 5000000);
});

test('Desember memperhitungkan pajak yang sudah dipotong', () => {
  const salary = { ...SALARY, basic_salary: 9800000, meal: 0, attendance_premium: 0 };
  const month = slip({ salary });
  const ytd = { gross: month.tax.month_gross * 11, pension: month.tax.month_pension * 11, withheld: month.deductions.pph21 * 11, months: 11 };
  const december = slip({ salary, ytd, isLastTaxMonth: true });
  assert.equal(december.tax.method, 'tahunan');
  assert.equal(december.deductions.pph21, december.tax.annual - ytd.withheld);
});

test('Desember memakai tarif bulanan bila slip tahun ini belum lengkap', () => {
  const salary = { ...SALARY, basic_salary: 9800000 };
  const ytd = { gross: 0, pension: 0, withheld: 0, months: 0 };
  const december = slip({ salary, ytd, isLastTaxMonth: true, monthsDue: 12 });
  assert.equal(december.tax.method, 'ter');
  assert.equal(december.tax.incomplete, true);
  assert.equal(december.deductions.pph21, slip({ salary }).deductions.pph21);
  assert.equal(slip({ salary, ytd, isLastTaxMonth: true, monthsDue: 1 }).tax.method, 'tahunan');
});

test('jumlah bulan gaji dalam setahun', () => {
  assert.equal(monthsDue('2027-12-01', '2024-06-01', 0), 12);
  assert.equal(monthsDue('2027-12-01', '2027-06-14', 0), 7);
  assert.equal(monthsDue('2027-12-01', '2027-11-28', 25), 1);
  assert.equal(monthsDue('2027-12-01', '2027-11-20', 25), 2);
});

test('THR penuh dan prorata', () => {
  assert.equal(calculateThr(SALARY, '2024-06-01', '2027-03-10'), 3200000);
  assert.equal(calculateThr(SALARY, '2026-09-10', '2027-03-10'), 1600000);
  assert.equal(calculateThr(SALARY, '2027-02-20', '2027-03-10'), 0);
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
