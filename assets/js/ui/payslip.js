// Slip gaji: satu bentuk untuk layar karyawan, pratinjau HR, dan cetak A4.
// Semua angkanya hasil akhir, dan kolom Perhitungan menunjukkan dari mana angka itu datang.

import { html } from '../core/dom.js';
import { eachDay } from '../core/date.js';
import { dateRange, dateShort, decimal, monthLong, number, rupiah } from '../core/format.js';
import { signed } from '../domain/identity.js';
import { linesOf } from '../domain/payroll.js';
import { STATUS } from '../domain/status.js';
import { inWords } from '../domain/words.js';
import { letterhead, printPages } from './print.js';

const TONE = { ...Object.fromEntries(Object.values(STATUS).map((s) => [s.letter, s.tone])), U: 'alfa' };
const sum = (values) => values.reduce((total, n) => total + (Number(n) || 0), 0);

/** Satu kotak per tanggal, dengan jam lembur berdiri di atasnya: bukti hari kerja dan lembur yang dibayar */
function calendar({ attendance: { strip }, overtime }, { start_date: start, end_date: end }) {
  if (!strip) return '';
  const hours = new Map();
  for (const o of overtime) hours.set(o.work_date, (hours.get(o.work_date) ?? 0) + Number(o.hours));
  const top = Math.max(4, ...hours.values());
  return html`<ol class="slip-days" aria-hidden="true">${eachDay(start, end).map((date, i) => {
    const letter = strip[i];
    const extra = hours.get(date);
    const tone = letter === 'L' ? 'is-extra' : TONE[letter] ?? (letter === '.' ? 'is-blank' : 'is-off');
    return html`<li>${extra > 0 && html`<i style="--h:${extra / top}"><span>${decimal(extra)}</span></i>`}<b class="${tone} ${letter === '½' && 'is-half'}">${TONE[letter] && letter !== 'H' && letter}</b><small>${+date.slice(8)}</small></li>`;
  })}</ol>`;
}

/** Ringkasan di bawah kalender. Yang nol tidak ditulis, kecuali hari hadir. */
function facts({ attendance: a, employee: e, overtime }, { start_date: start }) {
  const left = e.leave_remaining;
  const earlier = sum(overtime.filter((o) => o.work_date < start).map((o) => o.hours));
  return [
    [a.hadir, 'hari hadir'], [a.setengah_hari, 'kali setengah hari'], [a.dinas, 'hari dinas'], [a.training, 'hari training'], [a.izin, 'hari izin'], [a.sakit, 'hari sakit'],
    [a.cuti + a.cuti_khusus + a.cuti_pengganti, 'hari cuti'], [a.alfa, 'hari alfa'], [a.unpaid_off, 'hari libur tidak dibayar'], [a.late_count, 'kali telat'],
    [e.weekday_hours, 'jam lembur hari kerja'], [e.holiday_hours, 'jam lembur hari libur'], [earlier, 'jam di antaranya dari bulan sebelumnya'],
    left < 0 ? [-left, 'hari cuti dipinjam'] : [left, 'hari sisa cuti'],
  ].filter(([n], i) => n || i === 0);
}

export const slipTable = (title, lines, total) => html`<table class="slip-lines"><thead><tr><th>${title}</th><th>Perhitungan</th><th>Rupiah</th></tr></thead>
  <tbody>${lines.length ? lines.map((l) => html`<tr><td>${l.label}${l.note && html` <small>${l.note}</small>`}</td><td>${l.basis}</td><td>${number(l.amount)}</td></tr>`) : html`<tr><td colspan="3">Tidak ada ${title.toLowerCase()}.</td></tr>`}</tbody>
  <tfoot><tr><td colspan="2">Total ${title}</td><td>${number(total)}</td></tr></tfoot></table>`;

const EMPLOYER = { health: 'BPJS Kesehatan', jht: 'Jaminan Hari Tua', jp: 'Jaminan Pensiun', jkk: 'Kecelakaan Kerja', jkm: 'Kematian' };
export const employerParts = (employer) => Object.entries(EMPLOYER).map(([key, label]) => [label, Number(employer[key]) || 0]);

/** Siapa yang menerbitkan dan menandai dibayar */
function issued({ status, trail }) {
  if (status === 'draft') return 'Draf. Angkanya masih bisa berubah sampai periode ditutup.';
  const last = (act) => trail.findLast((t) => t.act === act);
  const [final, paid] = [last('final'), status === 'paid' && last('paid')];
  return [final && `Diterbitkan ${signed(final)}.`, paid && `Ditandai dibayar ${signed(paid)}.`].filter(Boolean).join(' ');
}

const sheet = (slip, period) => {
  const e = slip.employee;
  const lines = linesOf(slip);
  const layout = { employer: true, calendar: true, note: '', ...e.layout };
  const who = [
    ['Periode', dateRange(period.start_date, period.end_date)], ['Dibayar', period.pay_date ? dateShort(period.pay_date) : 'Menyusul'], ['Mulai Kerja', dateShort(e.join_date)],
    ['Rekening', [e.bank_name, e.bank_account_no].filter(Boolean).join(' ')], ['NPWP', e.npwp], ['Status PTKP', e.ptkp_status],
  ];
  return html`
    ${letterhead(html`<h2>Slip Gaji</h2><p>${monthLong(period.period_month)}</p>`)}
    <div class="slip-who"><div><b>${e.full_name}</b><p>${e.position}</p><p>${e.units?.join(', ') || e.department}</p><p>ID ${e.employee_no}</p></div>
      <dl>${who.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || '-'}</dd></div>`)}</dl></div>
    ${layout.calendar && calendar(slip, period)}
    <ul class="slip-facts">${facts(slip, period).map(([n, label]) => html`<li><b>${decimal(n)}</b> ${label}</li>`)}</ul>
    ${slipTable('Pendapatan', lines.filter((l) => l.group === 'income'), slip.gross)}
    ${slipTable('Potongan', lines.filter((l) => l.group === 'deduction'), slip.total_deductions)}
    <div class="slip-net"><div><b>Gaji Bersih</b><p>${inWords(slip.net)} rupiah</p></div><strong>${rupiah(slip.net)}</strong></div>
    ${layout.employer && sum(Object.values(slip.employer)) > 0 && html`<div class="slip-employer"><p>Dibayar perusahaan untuk Anda, di luar gaji bersih</p>
      <dl>${[...employerParts(slip.employer), ['Jumlah', sum(Object.values(slip.employer))]].map(([k, v]) => html`<div><dt>${k}</dt><dd>${number(v)}</dd></div>`)}</dl></div>`}
    <footer>${slip.notes && html`<p>Catatan: ${slip.notes}.</p>`}${layout.note && html`<p>${layout.note}</p>`}<p>${issued(period)} Slip ini dibuat oleh sistem dan sah tanpa tanda tangan.</p></footer>`;
};

/** @param slip baris payslips; @param period baris payroll_periods */
export const payslipView = (slip, period) => html`<article class="slip-paper"><div class="slip">${sheet(slip, period)}</div></article>`;

/** Cetak satu atau banyak slip, masing-masing di halamannya sendiri */
export function printPayslips(slips, period) {
  const title = `Slip Gaji ${monthLong(period.period_month)}${slips.length === 1 ? ` ${slips[0].employee.full_name}` : ''}`;
  return printPages(slips.map((slip) => html`<div class="slip">${sheet(slip, period)}</div>`), title);
}
