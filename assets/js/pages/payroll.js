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
import { board, empty, pageHead, panel, pill } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { toast } from '../ui/toast.js';

const total = (slips, key) => slips.reduce((t, s) => t + Number(s[key]), 0);

export default {
  tables: ['payroll_periods'],

  load: async () => ({ periods: await listPeriods() }),

  view: ({ periods }) => board(html`
    ${pageHead('Penggajian', { note: 'Gaji dihitung dari absensi, lembur yang disetujui, dan data gaji karyawan.', actions: html`<button class="btn" data-do="buka">${icon('plus')}Buka Periode</button>` })}
    ${periods.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Periode</th><th class="medium-only">Tanggal</th><th class="num">Karyawan</th><th class="num">Pendapatan</th><th class="num">Potongan</th><th class="num">Gaji Bersih</th><th>Status</th></tr></thead>
      <tbody>${periods.map((p) => html`<tr data-href="#/penggajian/${p.id}"><td><a class="strong" href="#/penggajian/${p.id}" style="text-decoration:none">${monthLong(p.period_month)}</a></td>
        <td class="medium-only nowrap">${dateRange(p.start_date, p.end_date)}</td><td class="num desktop-only">${p.payslips.length}</td><td class="num desktop-only">${rupiah(total(p.payslips, 'gross'))}</td><td class="num desktop-only">${rupiah(total(p.payslips, 'gross') - total(p.payslips, 'net'))}</td>
        <td class="num strong wide" data-label="Gaji Bersih">${rupiah(total(p.payslips, 'net'))}</td><td class="up">${pill(PERIOD_STATUS[p.status].label, PERIOD_STATUS[p.status].tone)}${p.status === 'paid' && html`<small class="desktop-only">${dateShort(p.pay_date)}</small>`}</td></tr>`)}</tbody></table></div>`
    : empty('Belum Ada Periode Gaji', 'Buka periode untuk menghitung gaji semua karyawan sekaligus.', { name: 'payroll' })}`, html`
    ${yearly(periods)}
    ${panel('Urutannya', html`<ol class="tips is-steps"><li><b>Buka Periode.</b> Gaji semua karyawan langsung dihitung.</li><li><b>Periksa.</b> Bereskan pengajuan yang menunggu dan hari tanpa catatan, lalu ubah komponen bila perlu.</li><li><b>Tutup Periode.</b> Slip terbit untuk karyawan.</li><li><b>Tandai Dibayar</b> setelah transfer selesai.</li></ol>`, ['#/panduan', 'Panduan'])}
    ${panel('Aturan Yang Dipakai', html`<div class="list">
      <div class="row"><span class="row-main">Tutup Buku</span><b>${app.settings.payroll_policy.cutoff_day ? `Tanggal ${app.settings.payroll_policy.cutoff_day}` : 'Akhir Bulan'}</b></div>
      <div class="row"><span class="row-main">PPh 21</span><b>${app.settings.payroll_policy.tax_method === 'ter' ? 'Otomatis' : 'Manual'}</b></div>
      <div class="row"><span class="row-main">Lembur Hari Libur</span><b>${app.settings.payroll_policy.overtime_holiday === 'tiered' ? 'Berjenjang' : '2 Kali'}</b></div></div>`, ['#/pengaturan/penggajian', 'Atur'])}`, 'late'),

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

/** Jumlah gaji tahun terakhir yang ada periodenya */
function yearly(periods) {
  if (!periods.length) return '';
  const year = periods[0].period_month.slice(0, 4);
  const rows = periods.filter((p) => p.period_month.startsWith(year));
  const sum = (key) => rows.reduce((t, p) => t + total(p.payslips, key), 0);
  return panel(`Sepanjang ${year}`, html`<p class="figure">${rupiah(sum('net'))}</p><p>Gaji bersih dari ${rows.length} periode. Sebelum potongan ${rupiah(sum('gross'))}.</p>`);
}

function lastWorkday(month) {
  let date = monthEnd(month);
  while (!isWorkday(date)) date = addDays(date, -1);
  return date;
}
