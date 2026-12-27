// Slip gaji: satu bentuk untuk layar karyawan, pratinjau HR, dan cetak A4

import { $, html, paint } from '../core/dom.js';
import { dateRange, dateShort, decimal, monthLong, number, rupiah } from '../core/format.js';
import { app } from '../core/store.js';
import { DEDUCTIONS, INCOME } from '../domain/payroll.js';

const table = (title, components, values, totalLabel, total) => html`<table>
  <thead><tr><th>${title}</th><th>Rp</th></tr></thead>
  <tbody>${components.filter((c) => Number(values[c.key])).map((c) => html`<tr><td>${c.label}</td><td>${number(values[c.key])}</td></tr>`)}
  <tr class="total"><td>${totalLabel}</td><td>${rupiah(total)}</td></tr></tbody></table>`;

const days = (a, slip) => [
  ['Work Day', a.hadir], ['Half Day', a.setengah_hari], ['Izin', a.izin], ['Sick Day', a.sakit], ['AL (Cuti)', a.cuti],
  ['Special Leave', a.cuti_khusus + a.cuti_pengganti], ['Official Leave', a.dinas + a.training], ['Absent (Alfa)', a.alfa], ['Late', a.late_count],
  ['OT Hari Kerja', slip.employee.weekday_hours && `${decimal(slip.employee.weekday_hours)} jam`],
  ['OT Hari Libur', slip.employee.holiday_hours && `${decimal(slip.employee.holiday_hours)} jam`],
  ['Remaining Leave', slip.employee.leave_remaining],
].filter(([label, value]) => value || label === 'Work Day' || label === 'Remaining Leave');

/** @param slip baris payslips; @param period baris payroll_periods */
export function payslipView(slip, period) {
  const e = slip.employee;
  const s = app.settings;
  const who = [['Employee ID', e.employee_no], ['Name', e.full_name], ['Department', e.department], ['Position', e.position], ['Join Date', dateShort(e.join_date)], ['Tax Status', e.ptkp_status], ['Bank Account', [e.bank_name, e.bank_account_no].filter(Boolean).join(' ')], ['Pay Date', dateShort(period.pay_date)]];
  return html`<article class="payslip">
    <header><div><h2>${s.company_name}</h2>${s.company_address && html`<p>${s.company_address}</p>`}</div>
      <div class="ps-title"><h2>Payslip</h2><p>${monthLong(period.period_month)}<br>${dateRange(period.start_date, period.end_date)}</p></div></header>
    <dl class="ps-who">${who.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || '-'}</dd></div>`)}</dl>
    <div class="ps-cols">${table('Pendapatan', INCOME, slip.income, 'Total Pendapatan', slip.gross)}${table('Potongan', DEDUCTIONS, slip.deductions, 'Total Potongan', slip.total_deductions)}</div>
    <div class="ps-net"><span>Gaji Bersih Diterima</span><b>${rupiah(slip.net)}</b></div>
    <dl class="ps-days">${days(slip.attendance, slip).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v ?? '-'}</dd></div>`)}</dl>
    <footer>${slip.notes && html`${slip.notes}. `}Slip ini dibuat otomatis oleh PeopleHub dan sah tanpa tanda tangan.</footer>
  </article>`;
}

/** Cetak satu atau banyak slip, masing-masing di halamannya sendiri */
export function printPayslips(slips, period) {
  const area = $('#cetak');
  paint(area, slips.map((slip) => payslipView(slip, period)));
  const title = document.title;
  document.title = slips.length === 1 ? `Slip Gaji ${slips[0].employee.full_name} ${monthLong(period.period_month)}` : `Slip Gaji ${monthLong(period.period_month)}`;
  addEventListener('afterprint', () => {
    document.title = title;
    paint(area, '');
  }, { once: true });
  print();
}
