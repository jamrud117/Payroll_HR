import { html } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { monthLong, rupiah } from '../core/format.js';
import { app } from '../core/store.js';
import { icon } from '../ui/icon.js';
import { board, empty, pageHead, panel } from '../ui/parts.js';
import { payslipView, printPayslips } from '../ui/payslip.js';

const READING = html`<ul class="tips"><li>Kolom <b>Perhitungan</b> menunjukkan asal setiap angka, misalnya hari masuk dikali uang makan sehari.</li>
  <li>Di kalender, kotak penuh berarti masuk kerja dan batang di atasnya jam lembur.</li><li>Untuk menyimpan PDF, tekan <b>Cetak Atau Simpan PDF</b>, lalu pilih tujuan Simpan sebagai PDF.</li></ul>`;

export default {
  tables: [],

  async load({ params }) {
    const slips = (await run(db.from('payslips').select('*, period:payroll_periods!inner(*)').eq('employee_id', app.me.id).in('period.status', ['final', 'paid'])))
      .sort((a, b) => b.period.period_month.localeCompare(a.period.period_month));
    return { slips, slip: slips.find((s) => s.id === params.id) };
  },

  view({ slip, slips }) {
    if (!slip) return empty('Slip Tidak Ditemukan', 'Slip mungkin sedang dibuka kembali oleh HR untuk diperbaiki.', { page: true, name: 'slip', action: html`<a class="btn btn-quiet" href="#/slip">Ke Daftar Slip</a>` });
    const before = slips[slips.indexOf(slip) + 1];
    return board(html`${pageHead(`Slip Gaji ${monthLong(slip.period.period_month)}`, { back: ['#/slip', 'Slip Gaji'], note: `Gaji bersih ${rupiah(slip.net)}`, actions: html`<button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak Atau Simpan PDF</button>` })}${payslipView(slip, slip.period)}`, html`
      ${before && panel(`Dibanding ${monthLong(before.period.period_month)}`, compare(slip, before))}
      ${slips.length > 1 && panel('Slip Lain', html`<div class="list">${slips.filter((s) => s !== slip).slice(0, 12).map((s) => html`<a class="row" href="#/slip/${s.id}"><span class="row-main"><b>${monthLong(s.period.period_month)}</b></span>${rupiah(s.net)}${icon('right')}</a>`)}</div>`)}
      ${panel('Membaca Slip', READING)}`, 'form');
  },

  actions: { cetak: (el, { data: { slip } }) => printPayslips([slip], slip.period) },
};

function compare(now, before) {
  const line = (label, key) => {
    const change = now[key] - before[key];
    return html`<div class="row"><span class="row-main">${label}</span><b class="nowrap">${change > 0 ? '+' : ''}${change ? rupiah(change) : 'Sama'}</b></div>`;
  };
  return html`<div class="list">${line('Pendapatan', 'gross')}${line('Potongan', 'total_deductions')}${line('Gaji Bersih', 'net')}</div>`;
}
