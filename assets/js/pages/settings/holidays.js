// Hari libur untuk semua karyawan, dan pengaturan libur per unit atau orang tertentu.
// Cuti bersama belum tentu libur, jadi aturannya dipilih per tanggal.

import { $, html } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { eachDay, monthEnd, monthStart, weekday } from '../../core/date.js';
import { dateFull, dayMonth } from '../../core/format.js';
import { app, inUnit, scheduleOn } from '../../core/store.js';
import { planWhen } from '../../domain/day-plan.js';
import { signed } from '../../domain/identity.js';
import { DAY_EFFECT, HOLIDAY_KIND, HOLIDAY_RULE, holidayRule } from '../../domain/status.js';
import { listEmployees } from '../../services/employees.js';
import { deleteHoliday, listDayPlans, listHolidays, saveHoliday, setHolidayRule } from '../../services/settings.js';
import { calendar } from '../../ui/calendar.js';
import { confirmDialog, formDialog } from '../../ui/dialog.js';
import { field, optionList, select, validate } from '../../ui/form.js';
import { help, icon } from '../../ui/icon.js';
import { empty, pill } from '../../ui/parts.js';
import { openPop } from '../../ui/popover.js';
import { toast, toastError } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const RULES = Object.entries(HOLIDAY_RULE).map(([key, r]) => [key, r.label]);
const RULE_NOTE = {
  libur: 'Bukan hari kerja. Saldo cuti tidak berkurang.',
  potong: 'Bukan hari kerja. Saldo cuti setiap karyawan berkurang 1 hari, kecuali yang tetap absen hari itu. Menurut UU 27/2026 Pasal 118 ayat 6 cuti bersama tidak mengurangi cuti tahunan, jadi pakai hanya bila sudah disepakati.',
  masuk: 'Hari kerja biasa. Yang tidak masuk perlu mengajukan cuti atau izin.',
};
const TONE = { libur: 'is-holiday', potong: 'cuti', masuk: 'netral' };

export default settingsPage('libur', {
  async load({ query }) {
    const year = Number(query.tahun) || +today().slice(0, 4);
    if (query.tab === 'unit') {
      const [plans, employees] = await Promise.all([listDayPlans(year), listEmployees()]);
      return { year, plans, employees };
    }
    return { year, rows: await listHolidays(year) };
  },

  view: (data, { query }) => html`
    <div class="section-head"><h2>Hari Libur</h2><div class="stepper"><button type="button" class="icon-btn" data-do="tahun" data-value="${data.year - 1}" aria-label="Tahun Sebelumnya">${icon('left')}</button><b style="padding:0 .8rem">${data.year}</b><button type="button" class="icon-btn" data-do="tahun" data-value="${data.year + 1}" aria-label="Tahun Berikutnya">${icon('right')}</button></div></div>
    <div class="tabs">${[['', 'Semua Karyawan'], ['unit', 'Per Unit Atau Orang']].map(([key, label]) => html`<button type="button" data-do="tab" data-value="${key}" aria-pressed="${(query.tab ?? '') === key}">${label}</button>`)}</div>
    ${data.plans ? planList(data) : companyCalendar(data)}`,

  actions: {
    tab: (el, ctx) => ctx.setQuery({ tab: el.dataset.value }),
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
      const result = await formDialog({
        title: `Atur ${dates.length} Cuti Bersama ${year}`, body: `Berlaku untuk semua cuti bersama tahun ${year} yang belum lewat. Setelah ini tiap tanggal masih bisa diubah sendiri-sendiri.`, yes: 'Terapkan',
        fields: RULES.map(([key, label], i) => html`<label class="check"><input type="radio" name="rule" value="${key}" ${i === 0 && 'checked'}><span>${label}<small>${RULE_NOTE[key]}</small></span></label>`),
      });
      if (!result) return;
      await setHolidayRule(dates, HOLIDAY_RULE[result.data.rule]);
      toast(`${dates.length} cuti bersama diatur: ${HOLIDAY_RULE[result.data.rule].label}.`);
      await ctx.reload();
    },
    lain(el, ctx) {
      const h = ctx.data.rows.find((x) => x.holiday_date === el.dataset.date);
      const by = h.changed_by ?? h.made_by;
      const box = openPop(el, html`${by && html`<div class="pop-head"><small class="muted">${h.changed_by ? 'Diubah' : 'Ditambahkan'} ${signed(by)}</small></div><hr>`}<a href="#/informasi/baru?libur=${h.holiday_date}">${icon('news')}Umumkan Di Informasi</a><a href="#/pengaturan/libur/baru?tanggal=${h.holiday_date}&nama=${encodeURIComponent(h.name)}&sebagai=${h.is_off ? 'masuk' : 'libur'}">${icon('people')}Beda Untuk Unit Tertentu</a><hr><button type="button" class="danger" data-delete>${icon('trash')}Hapus</button>`);
      box?.querySelector('[data-delete]').addEventListener('click', () => remove(h, ctx).catch(toastError));
    },
  },
});

/** Libur nasional, cuti bersama, dan libur perusahaan: berlaku untuk semua karyawan */
function companyCalendar({ year, rows }) {
  const joint = rows.filter((h) => h.kind === 'cuti_bersama');
  const fixed = rows.filter((h) => h.kind !== 'cuti_bersama');
  const upcoming = joint.filter((h) => h.holiday_date > today());
  return html`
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
}

/** Libur untuk sebagian karyawan, yang berjalan dan akan datang lebih dulu */
function planList({ year, plans, employees }) {
  const nameOf = new Map([...[...app.units.values()].map((u) => [u.id, u.name]), ...employees.map((e) => [e.id, e.full_name])]);
  const count = (p) => (p.scope === 'all' ? employees.length : p.scope === 'employee' ? p.targets.filter((id) => nameOf.has(id)).length : employees.filter((e) => p.targets.some((unit) => inUnit(e, unit))).length);
  const names = (p) => (p.scope === 'all' ? 'Semua karyawan' : `${p.targets.slice(0, 3).map((id) => nameOf.get(id) ?? 'yang sudah keluar').join(', ')}${p.targets.length > 3 ? ` dan ${p.targets.length - 3} lainnya` : ''}`);
  const row = (p) => html`<a class="row is-tagged" href="#/pengaturan/libur/${p.id}"><span class="row-icon">${icon(p.effect === 'masuk' ? 'briefcase' : 'palm')}</span><span class="row-main"><b>${p.name}</b><small>${names(p)}${p.scope !== 'all' && `. ${count(p)} orang`}</small><small>${planWhen(p)}</small><small>${p.changed_by ? 'Diubah' : 'Dibuat'} ${signed(p.changed_by ?? p.made_by)}</small></span>
    <span class="row-tags">${pill(DAY_EFFECT[p.effect].label, DAY_EFFECT[p.effect].tone)}</span>${icon('right')}</a>`;
  const groups = [['Berjalan Dan Akan Datang', plans.filter((p) => p.end_date >= today())], ['Sudah Lewat', plans.filter((p) => p.end_date < today()).reverse()]];
  const add = html`<a class="btn" href="#/pengaturan/libur/baru">${icon('plus')}Atur Libur</a>`;
  return html`<div class="section-head" style="margin-top:1.8rem"><p class="muted">Yang paling khusus didahulukan: perorangan, seksi, departemen, divisi, lalu kalender perusahaan.</p>${plans.length > 0 && add}</div>
    ${plans.length ? groups.filter(([, list]) => list.length).map(([title, list]) => html`<section class="section"><div class="section-head"><h2>${title}</h2></div><div class="list">${list.map(row)}</div></section>`)
    : empty(`Belum Ada Di ${year}`, 'Liburkan satu divisi, seksi, atau beberapa orang saja. Absensi, saldo cuti, lembur, dan gajinya ikut menyesuaikan.', { name: 'palm', action: add })}`;
}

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
    return calendar(month, { employee: null, note: `${work} hari kerja`, look: (d) => byDate.has(d) ? { tone: TONE[holidayRule(byDate.get(d))], note: `${byDate.get(d).name}${byDate.get(d).kind === 'cuti_bersama' ? `, ${HOLIDAY_RULE[holidayRule(byDate.get(d))].label}` : ''}` } : {} });
  });
}
