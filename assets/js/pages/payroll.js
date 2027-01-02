import { $, html } from '../core/dom.js';
import { thisMonth } from '../core/clock.js';
import { addDays, addMonths, monthEnd } from '../core/date.js';
import { dateRange, dateShort, monthLong, rupiah } from '../core/format.js';
import { isWorkday } from '../core/store.js';
import { periodRange } from '../domain/payroll.js';
import { taxPolicy } from '../domain/rules.js';
import { PERIOD_STATUS } from '../domain/status.js';
import { calculatePeriod, listPeriods, openPeriod } from '../services/payroll.js';
import { listRules, rulesAt } from '../services/rules.js';
import { formDialog } from '../ui/dialog.js';
import { field } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { board, empty, pageHead, panel, pill } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { toast } from '../ui/toast.js';

const total = (slips, key) => slips.reduce((t, s) => t + Number(s[key]), 0);

export default {
  tables: ['payroll_periods', 'payroll_rules'],

  async load() {
    const [periods, versions] = await Promise.all([listPeriods(), listRules()]);
    return { periods, versions };
  },

  view: ({ periods, versions }) => board(html`
    ${pageHead('Penggajian', { note: 'Gaji dihitung dari absensi, lembur yang disetujui, dan data gaji karyawan.', actions: html`<button class="btn" data-do="buka">${icon('plus')}Buka Periode</button>` })}
    ${periods.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Periode</th><th class="medium-only">Tanggal</th><th class="num">Karyawan</th><th class="num">Pendapatan</th><th class="num">Potongan</th><th class="num">Gaji Bersih</th><th>Status</th></tr></thead>
      <tbody>${periods.map((p) => html`<tr data-href="#/penggajian/${p.id}"><td><a class="strong" href="#/penggajian/${p.id}" style="text-decoration:none">${monthLong(p.period_month)}</a></td>
        <td class="medium-only nowrap">${dateRange(p.start_date, p.end_date)}</td><td class="num desktop-only">${p.payslips.length}</td><td class="num desktop-only">${rupiah(total(p.payslips, 'gross'))}</td><td class="num desktop-only">${rupiah(total(p.payslips, 'gross') - total(p.payslips, 'net'))}</td>
        <td class="num strong wide" data-label="Gaji Bersih">${rupiah(total(p.payslips, 'net'))}</td><td class="up">${pill(PERIOD_STATUS[p.status].label, PERIOD_STATUS[p.status].tone)}${p.status === 'paid' && html`<small class="desktop-only">${dateShort(p.pay_date)}</small>`}</td></tr>`)}</tbody></table></div>`
    : empty('Belum Ada Periode Gaji', 'Buka periode untuk menghitung gaji semua karyawan sekaligus.', { name: 'payroll' })}`, html`
    ${yearly(periods)}
    ${panel('Urutannya', html`<ol class="tips is-steps"><li><b>Buka Periode.</b> Gaji semua karyawan langsung dihitung.</li><li><b>Periksa.</b> Bereskan pengajuan yang menunggu dan hari tanpa catatan, lalu ubah komponen bila perlu.</li><li><b>Tutup Periode.</b> Slip terbit untuk karyawan.</li><li><b>Tandai Dibayar</b> setelah transfer selesai.</li></ol>`, ['#/panduan', 'Panduan'])}
    ${currentRules(rulesAt(versions, `${thisMonth()}-01`))}`, 'late'),

  actions: {
    async buka(el, ctx) {
      const taken = new Set(ctx.data.periods.map((p) => p.period_month.slice(0, 7)));
      const latest = ctx.data.periods[0]?.period_month.slice(0, 7);
      const suggestion = latest ? addMonths(latest, 1) : thisMonth();
      const result = await formDialog({
        title: 'Buka Periode Gaji', yes: 'Buka Dan Hitung', rules: { end: (d) => (d.end < d.start ? 'Tidak boleh sebelum tanggal mulai.' : '') },
        fields: html`${field({ name: 'month', type: 'month', label: 'Bulan', value: suggestion, required: true })}
          <div class="grid">${field({ name: 'start', type: 'date', label: 'Absensi Dari', required: true, span: 6, help: 'Absensi dan lembur pada rentang ini yang dihitung. Tanggal tutup buku bisa diatur di Pengaturan, Penggajian.' })}${field({ name: 'end', type: 'date', label: 'Sampai', required: true, span: 6 })}</div>
          ${field({ name: 'pay', type: 'date', label: 'Tanggal Gajian', required: true })}`,
        onOpen(box) {
          const { month, start, end, pay } = $('form', box).elements;
          const fill = () => {
            if (!month.value) return;
            const range = periodRange(month.value, rulesAt(ctx.data.versions, `${month.value}-01`).rules.cutoff_day);
            setValue(start, range.start);
            setValue(end, range.end);
            setValue(pay, lastWorkday(month.value));
          };
          fill();
          month.addEventListener('change', fill);
        },
      });
      if (!result) return;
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

function currentRules({ start_month: start, rules }) {
  const line = (label, value) => html`<div class="row"><span class="row-main">${label}</span><b>${value}</b></div>`;
  return panel('Aturan Yang Berlaku', html`<div class="list">${line('Sejak', monthLong(start))}${line('Tutup Buku', rules.cutoff_day ? `Tanggal ${rules.cutoff_day}` : 'Akhir Bulan')}
    ${line('Upah Minimum', rupiah(rules.wage.minimum))}${line('PPh 21', rules.tax.method === 'auto' ? 'Otomatis' : 'Diisi Sendiri')}</div><p style="margin-top:.9rem">Kebijakan pajak: ${taxPolicy(rules).name}.</p>`, ['#/pengaturan/penggajian', 'Atur']);
}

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
  while (!isWorkday(date, null)) date = addDays(date, -1);
  return date;
}
