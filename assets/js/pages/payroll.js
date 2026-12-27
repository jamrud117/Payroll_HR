import { $, html } from '../core/dom.js';
import { thisMonth } from '../core/clock.js';
import { addDays, addMonths, monthEnd } from '../core/date.js';
import { dateRange, dateShort, monthLong, rupiah } from '../core/format.js';
import { app, isWorkday } from '../core/store.js';
import { periodRange } from '../domain/payroll.js';
import { PERIOD_STATUS } from '../domain/status.js';
import { calculatePeriod, listPeriods, openPeriod } from '../services/payroll.js';
import { openDialog } from '../ui/dialog.js';
import { field } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { empty, pageHead, pill } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { toast } from '../ui/toast.js';

const total = (slips, key) => slips.reduce((t, s) => t + Number(s[key]), 0);

export default {
  tables: ['payroll_periods'],

  load: async () => ({ periods: await listPeriods() }),

  view: ({ periods }) => html`
    ${pageHead('Penggajian', { note: 'Gaji dihitung dari absensi, lembur yang disetujui, dan data gaji karyawan.', actions: html`<button class="btn" data-do="buka">${icon('plus')}Buka Periode</button>` })}
    ${periods.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Periode</th><th>Tanggal</th><th class="num">Karyawan</th><th class="num">Pendapatan</th><th class="num">Gaji Bersih</th><th>Status</th></tr></thead>
      <tbody>${periods.map((p) => html`<tr data-href="#/penggajian/${p.id}"><td><a class="strong" href="#/penggajian/${p.id}" style="text-decoration:none">${monthLong(p.period_month)}</a></td>
        <td class="desktop-only nowrap">${dateRange(p.start_date, p.end_date)}</td><td class="num desktop-only">${p.payslips.length}</td><td class="num desktop-only">${rupiah(total(p.payslips, 'gross'))}</td>
        <td class="num strong wide" data-label="Gaji Bersih">${rupiah(total(p.payslips, 'net'))}</td><td class="up">${pill(PERIOD_STATUS[p.status].label, PERIOD_STATUS[p.status].tone)}${p.status === 'paid' && html`<small class="desktop-only">${dateShort(p.pay_date)}</small>`}</td></tr>`)}</tbody></table></div>`
    : empty('Belum Ada Periode Gaji', 'Buka periode untuk menghitung gaji semua karyawan sekaligus.', { name: 'payroll' })}`,

  actions: {
    async buka(el, ctx) {
      const taken = new Set(ctx.data.periods.map((p) => p.period_month.slice(0, 7)));
      const latest = ctx.data.periods[0]?.period_month.slice(0, 7);
      const suggestion = latest ? addMonths(latest, 1) : thisMonth();
      const result = await openDialog(html`<div class="dialog-body"><h2>Buka Periode Gaji</h2>
        ${field({ name: 'month', type: 'month', label: 'Bulan', value: suggestion, required: true })}
        <div class="grid">${field({ name: 'start', type: 'date', label: 'Absensi Dari', required: true, span: 6, help: 'Absensi dan lembur pada rentang ini yang dihitung. Tanggal tutup buku bisa diatur di Pengaturan, Penggajian.' })}${field({ name: 'end', type: 'date', label: 'Sampai', required: true, span: 6 })}</div>
        ${field({ name: 'pay', type: 'date', label: 'Tanggal Gajian', required: true })}</div>
        <div class="dialog-foot"><button type="button" class="btn btn-quiet" data-close>Batal</button><button class="btn" value="ya">Buka Dan Hitung</button></div>`, {
        onOpen(box) {
          const { month, start, end, pay } = $('form', box).elements;
          const fill = () => {
            if (!month.value) return;
            const range = periodRange(month.value, app.settings.payroll_policy.cutoff_day);
            setValue(start, range.start);
            setValue(end, range.end);
            setValue(pay, lastWorkday(month.value));
          };
          fill();
          month.addEventListener('change', fill);
        },
      });
      if (result?.value !== 'ya') return;
      const { month, start, end, pay } = result.data;
      if (taken.has(month)) {
        toast(`Periode ${monthLong(month)} sudah ada.`, { error: true });
        return;
      }
      if (!month || !start || !end || end < start) {
        toast('Periksa lagi tanggal periodenya.', { error: true });
        return;
      }
      const period = await openPeriod(month, start, end, pay || null);
      try {
        toast(`Gaji ${await calculatePeriod(period)} karyawan dihitung.`);
      } catch (error) {
        await ctx.reload(); // periodenya sudah terbuka, jadi tetap tampil di daftar
        throw error;
      }
      ctx.go(`/penggajian/${period.id}`);
    },
  },
};

function lastWorkday(month) {
  let date = monthEnd(month);
  while (!isWorkday(date)) date = addDays(date, -1);
  return date;
}
