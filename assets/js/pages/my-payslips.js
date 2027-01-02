import { html } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { dateShort, monthLong, rupiah } from '../core/format.js';
import { app } from '../core/store.js';
import { icon } from '../ui/icon.js';
import { board, empty, pageHead, panel } from '../ui/parts.js';

export default {
  tables: ['payroll_periods'],

  load: async () => (await run(db.from('payslips').select('id, gross, total_deductions, net, tax:deductions->pph21, period:payroll_periods!inner(period_month, pay_date, status)').eq('employee_id', app.me.id).in('period.status', ['final', 'paid'])))
    .sort((a, b) => b.period.period_month.localeCompare(a.period.period_month)),

  view: (slips) => board(html`
    ${pageHead('Slip Gaji', { note: 'Slip muncul di sini setelah HR menutup periode gaji.' })}
    ${slips.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Bulan</th><th>Dibayar</th><th class="num">Pendapatan</th><th class="num">Potongan</th><th class="num">Gaji Bersih</th><th><span class="sr-only">Buka</span></th></tr></thead>
      <tbody>${slips.map((s) => html`<tr data-href="#/slip/${s.id}"><td><span class="person"><span class="row-icon">${icon('slip')}</span><a class="strong" href="#/slip/${s.id}" style="text-decoration:none">${monthLong(s.period.period_month)}</a></span></td>
        <td class="nowrap wide" data-label="Dibayar">${s.period.pay_date ? dateShort(s.period.pay_date) : 'Menyusul'}</td><td class="num desktop-only">${rupiah(s.gross)}</td><td class="num desktop-only">${rupiah(s.total_deductions)}</td>
        <td class="num strong up">${rupiah(s.net)}</td><td class="actions desktop-only">${icon('right')}</td></tr>`)}</tbody></table></div>`
      : empty('Belum Ada Slip Gaji', 'Anda akan mendapat notifikasi saat slip pertama terbit.', { name: 'slip' })}`, html`
    ${slips.length > 0 && yearly(slips)}
    ${panel('Membaca Slip', html`<ul class="tips"><li>Setiap angka sudah hasil akhir. Cara menghitungnya ditulis di sampingnya.</li><li><b>Overtime</b> adalah lembur yang sudah disetujui.</li><li><b>Income Tax (PPh21)</b> dihitung ulang setahun penuh di bulan Desember.</li></ul><p style="margin-top:1rem">Ada angka yang terasa keliru? Tanyakan ke HR sebelum bulan berikutnya ditutup.</p>`)}`),
};

/** Jumlah tahun terbaru yang ada slipnya */
function yearly(slips) {
  const year = slips[0].period.period_month.slice(0, 4);
  const rows = slips.filter((s) => s.period.period_month.startsWith(year));
  const sum = (key) => rows.reduce((t, s) => t + (Number(s[key]) || 0), 0);
  return panel(`Sepanjang ${year}`, html`<p class="figure">${rupiah(sum('net'))}</p><p>Gaji bersih dari ${rows.length} slip.</p>
    <div class="list" style="margin-top:1.4rem"><div class="row"><span class="row-main">Pendapatan</span><b>${rupiah(sum('gross'))}</b></div><div class="row"><span class="row-main">Potongan</span><b>${rupiah(sum('total_deductions'))}</b></div><div class="row"><span class="row-main">Termasuk PPh 21</span><b>${rupiah(sum('tax'))}</b></div></div>`);
}
