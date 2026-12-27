import { html } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { dateShort, monthLong, rupiah } from '../core/format.js';
import { app } from '../core/store.js';
import { icon } from '../ui/icon.js';
import { empty, pageHead } from '../ui/parts.js';

export default {
  tables: ['payroll_periods'],

  load: () => run(db.from('payslips').select('id, gross, total_deductions, net, period:payroll_periods!inner(period_month, pay_date, status)').eq('employee_id', app.me.id).in('period.status', ['final', 'paid'])),

  view(rows) {
    const list = [...rows].sort((a, b) => b.period.period_month.localeCompare(a.period.period_month));
    return html`${pageHead('Slip Gaji', { note: 'Slip muncul di sini setelah HR menutup periode gaji.' })}
      ${list.length ? html`<div class="list">${list.map((s) => html`<a class="row" href="#/slip/${s.id}"><span class="row-icon">${icon('slip')}</span>
        <span class="row-main"><b>${monthLong(s.period.period_month)}</b><small>${s.period.pay_date ? `Dibayar ${dateShort(s.period.pay_date)}` : 'Tanggal bayar menyusul'}</small></span>
        <span class="num"><b>${rupiah(s.net)}</b></span>${icon('right')}</a>`)}</div>`
        : empty('Belum Ada Slip Gaji', 'Anda akan mendapat notifikasi saat slip pertama terbit.', { name: 'slip' })}`;
  },
};
