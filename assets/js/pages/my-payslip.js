import { html } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { monthLong } from '../core/format.js';
import { icon } from '../ui/icon.js';
import { empty, pageHead } from '../ui/parts.js';
import { payslipView, printPayslips } from '../ui/payslip.js';

export default {
  load: async ({ params }) => ({ slip: await run(db.from('payslips').select('*, period:payroll_periods(*)').eq('id', params.id).maybeSingle()) }),

  view({ slip }) {
    if (!slip) return empty('Slip Tidak Ditemukan', 'Slip mungkin sedang dibuka kembali oleh HR untuk diperbaiki.', { name: 'slip', action: html`<a class="btn btn-quiet" href="#/slip">Ke Daftar Slip</a>` });
    return html`${pageHead(`Slip Gaji ${monthLong(slip.period.period_month)}`, { back: ['#/slip', 'Slip Gaji'], actions: html`<button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak Atau Simpan PDF</button>` })}${payslipView(slip, slip.period)}`;
  },

  actions: { cetak: (el, { data: { slip } }) => printPayslips([slip], slip.period) },
};
