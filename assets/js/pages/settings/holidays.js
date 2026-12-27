// Hari libur. Cuti bersama belum tentu libur, jadi aturannya dipilih per tanggal.

import { $, html } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { eachDay, monthEnd, monthStart, weekday } from '../../core/date.js';
import { dateFull, dayMonth } from '../../core/format.js';
import { scheduleOn } from '../../core/store.js';
import { HOLIDAY_KIND, HOLIDAY_RULE, holidayRule } from '../../domain/status.js';
import { deleteHoliday, listHolidays, saveHoliday, setHolidayRule } from '../../services/settings.js';
import { calendar } from '../../ui/calendar.js';
import { confirmDialog, openDialog } from '../../ui/dialog.js';
import { field, optionList, select, validate } from '../../ui/form.js';
import { help, icon } from '../../ui/icon.js';
import { empty, pill } from '../../ui/parts.js';
import { openPop } from '../../ui/popover.js';
import { toast, toastError } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const RULES = Object.entries(HOLIDAY_RULE).map(([key, r]) => [key, r.label]);
const RULE_NOTE = {
  libur: 'Bukan hari kerja. Saldo cuti tidak berkurang.',
  potong: 'Bukan hari kerja. Saldo cuti setiap karyawan berkurang 1 hari, kecuali yang tetap absen hari itu.',
  masuk: 'Hari kerja biasa. Yang tidak masuk perlu mengajukan cuti atau izin.',
};
const TONE = { libur: 'is-holiday', potong: 'cuti', masuk: 'netral' };

export default settingsPage('libur', {
  async load({ query }) {
    const year = Number(query.tahun) || +today().slice(0, 4);
    return { year, rows: await listHolidays(year) };
  },

  view({ year, rows }) {
    const joint = rows.filter((h) => h.kind === 'cuti_bersama');
    const fixed = rows.filter((h) => h.kind !== 'cuti_bersama');
    const upcoming = joint.filter((h) => h.holiday_date > today());
    return html`
      <div class="section-head"><h2>Hari Libur Dan Cuti Bersama</h2><div class="stepper"><button type="button" class="icon-btn" data-do="tahun" data-value="${year - 1}" aria-label="Tahun Sebelumnya">${icon('left')}</button><b style="padding:0 .8rem">${year}</b><button type="button" class="icon-btn" data-do="tahun" data-value="${year + 1}" aria-label="Tahun Berikutnya">${icon('right')}</button></div></div>
      <form data-do="tambah" data-change="jenis" novalidate style="margin-top:1.8rem"><div class="add-row">
        ${field({ name: 'date', type: 'date', label: 'Tanggal', required: true, min: `${year}-01-01`, max: `${year}-12-31` })}
        ${field({ name: 'name', label: 'Nama', required: true, maxlength: 80 })}
        ${select({ name: 'kind', label: 'Jenis', value: 'perusahaan', options: Object.entries(HOLIDAY_KIND) })}
        <div data-rule hidden>${select({ name: 'rule', label: 'Aturan', value: 'libur', options: RULES })}</div>
        <button class="btn btn-quiet">${icon('plus')}Tambah</button></div></form>
      ${!rows.length ? empty(`Libur ${year} Belum Diisi`, 'Isi setelah SKB 3 Menteri tentang hari libur nasional dan cuti bersama tahun itu terbit.', { name: 'calendar' }) : html`
      <div class="columns is-roomy">
        <section class="section">
          <div class="section-head"><div style="display:flex;align-items:center;gap:.8rem"><h2>Cuti Bersama</h2>${help(`${RULES.map(([key, label]) => `${label}: ${RULE_NOTE[key]}`).join(' ')} Pada Potong Cuti, karyawan yang belum punya hak cuti tercatat meminjam.`)}</div>
            ${upcoming.length > 1 && html`<button type="button" class="btn btn-quiet btn-sm" data-do="sekaligus">Atur Sekaligus</button>`}</div>
          <p class="muted" style="margin:-.4rem 0 1.2rem">Belum tentu libur. Pilih aturannya untuk tiap tanggal.</p>
          ${joint.length ? html`<div class="list">${joint.map((h) => html`<div class="row"><span class="row-main"><b>${h.name}</b><small>${dateFull(h.holiday_date)}</small></span>
            <select class="input input-sm rule-pick" aria-label="Aturan ${h.name}, ${dayMonth(h.holiday_date)}" data-change="aturan" data-date="${h.holiday_date}">${optionList(RULES, holidayRule(h))}</select>${more(h)}</div>`)}</div>`
            : html`<p class="muted">Belum ada cuti bersama yang diisi untuk ${year}.</p>`}
        </section>
        <section class="section">
          <div class="section-head"><h2>Libur Nasional Dan Perusahaan</h2></div>
          ${fixed.length ? html`<div class="list">${fixed.map((h) => html`<div class="row"><span class="row-main"><b>${h.name}</b><small>${dateFull(h.holiday_date)}</small></span>${h.kind === 'perusahaan' && pill('Perusahaan', 'izin')}${more(h)}</div>`)}</div>`
            : html`<p class="muted">Belum ada yang diisi untuk ${year}.</p>`}
        </section>
      </div>`}
      <section class="section"><div class="section-head"><h2>Kalender ${year}</h2><p class="legend" style="margin:0"><span><b class="cal-key is-holiday">1</b>Libur</span><span><b class="cal-key cuti">1</b>Libur, Potong Cuti</span><span><b class="cal-key netral">1</b>Cuti Bersama Tetap Masuk</span></p></div>
        <div class="year">${yearView(year, new Map(rows.map((h) => [h.holiday_date, h])))}</div></section>`;
  },

  actions: {
    tahun: (el, ctx) => ctx.setQuery({ tahun: el.dataset.value }),
    jenis(form, ctx) {
      $('[data-rule]', ctx.root).hidden = form.elements.kind.value !== 'cuti_bersama';
    },
    async tambah(form, ctx) {
      const d = validate(form);
      if (!d) return;
      const { is_off, uses_quota } = HOLIDAY_RULE[d.kind === 'cuti_bersama' ? d.rule : 'libur'];
      await saveHoliday({ holiday_date: d.date, name: d.name, kind: d.kind, is_off, uses_quota });
      toast(`${d.name} ditambahkan.`);
      await ctx.reload();
    },
    async aturan(el, ctx) {
      const { name } = ctx.data.rows.find((h) => h.holiday_date === el.dataset.date);
      try {
        await setHolidayRule([el.dataset.date], HOLIDAY_RULE[el.value]);
        toast(`${name}: ${HOLIDAY_RULE[el.value].label}.`);
      } finally {
        await ctx.reload();
      }
    },
    async sekaligus(el, ctx) {
      const { rows, year } = ctx.data;
      const dates = rows.filter((h) => h.kind === 'cuti_bersama' && h.holiday_date > today()).map((h) => h.holiday_date);
      const result = await openDialog(html`<div class="dialog-body"><h2>Atur ${dates.length} Cuti Bersama ${year}</h2><p>Berlaku untuk semua cuti bersama tahun ${year} yang belum lewat. Setelah ini tiap tanggal masih bisa diubah sendiri-sendiri.</p>
        ${RULES.map(([key, label], i) => html`<label class="check"><input type="radio" name="rule" value="${key}" ${i === 0 && 'checked'}><span>${label}<small>${RULE_NOTE[key]}</small></span></label>`)}</div>
        <div class="dialog-foot"><button type="button" class="btn btn-quiet" data-close>Batal</button><button class="btn" value="ya">Terapkan</button></div>`);
      if (result?.value !== 'ya') return;
      await setHolidayRule(dates, HOLIDAY_RULE[result.data.rule]);
      toast(`${dates.length} cuti bersama diatur: ${HOLIDAY_RULE[result.data.rule].label}.`);
      await ctx.reload();
    },
    lain(el, ctx) {
      const h = ctx.data.rows.find((x) => x.holiday_date === el.dataset.date);
      const box = openPop(el, html`<a href="#/informasi/baru?libur=${h.holiday_date}">${icon('news')}Umumkan Di Informasi</a><hr><button type="button" class="danger" data-delete>${icon('trash')}Hapus</button>`);
      box?.querySelector('[data-delete]').addEventListener('click', () => remove(h, ctx).catch(toastError));
    },
  },
});

const more = (h) => html`<button type="button" class="icon-btn" data-do="lain" data-date="${h.holiday_date}" aria-label="Tindakan Untuk ${h.name}, ${dayMonth(h.holiday_date)}" aria-expanded="false">${icon('more')}</button>`;

async function remove(h, ctx) {
  if (!await confirmDialog({ title: `Hapus ${h.name}?`, body: `${dayMonth(h.holiday_date)} kembali menjadi hari kerja biasa bila jatuh di hari kerja. Absensi, cuti, dan lembur pada tanggal itu dihitung ulang.`, yes: 'Hapus', danger: true })) return;
  await deleteHoliday(h.holiday_date);
  toast(`${h.name} dihapus.`);
  await ctx.reload();
}

function yearView(year, byDate) {
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const work = eachDay(monthStart(month), monthEnd(month)).filter((d) => weekday(d) in scheduleOn(d).days && !byDate.get(d)?.is_off).length;
    return calendar(month, { note: `${work} hari kerja`, look: (d) => byDate.has(d) ? { tone: TONE[holidayRule(byDate.get(d))], note: `${byDate.get(d).name}${byDate.get(d).kind === 'cuti_bersama' ? `, ${HOLIDAY_RULE[holidayRule(byDate.get(d))].label}` : ''}` } : {} });
  });
}
