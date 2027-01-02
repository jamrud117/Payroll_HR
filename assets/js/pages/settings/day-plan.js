// Atur libur untuk unit, beberapa orang, atau semua karyawan: kapan, dan diliburkan sebagai apa

import { html } from '../../core/dom.js';
import { AppError } from '../../core/api.js';
import { today } from '../../core/clock.js';
import { addDays, eachDay } from '../../core/date.js';
import { dayMonth, listed, monthLong } from '../../core/format.js';
import { app, inUnit, isWorkday } from '../../core/store.js';
import { afterPlan, changedDates, planDates } from '../../domain/day-plan.js';
import { DAY_EFFECT, SHORTFALL } from '../../domain/status.js';
import { topUnits } from '../../domain/units.js';
import { clockedIn } from '../../services/attendance.js';
import { leaveBalances, listEmployees } from '../../services/employees.js';
import { listPeriods } from '../../services/payroll.js';
import { deleteDayPlan, getDayPlan, saveDayPlan } from '../../services/settings.js';
import { confirmDialog } from '../../ui/dialog.js';
import { checkedValues, field, section, select, toggle, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty, notice } from '../../ui/parts.js';
import { employeePicker } from '../../ui/picker.js';
import { toast } from '../../ui/toast.js';
import { stamps } from '../../ui/trail.js';
import { settingsPage } from './layout.js';

const SCOPES = [['unit', 'Per Unit'], ['employee', 'Orang Tertentu'], ['all', 'Semua Karyawan']];
const WEEK = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const LIST = '/pengaturan/libur?tab=unit';

const chosenPeople = ({ draft, employees }) => employees.filter((e) => draft.scope === 'all'
  || (draft.scope === 'employee' ? draft.targets.includes(e.id) : draft.targets.some((unit) => inUnit(e, unit))));
const companyDay = (date) => isWorkday(date, null);

export default settingsPage('libur', {
  async load({ params, query }) {
    const fresh = params.id === 'baru';
    const [employees, periods, plan] = await Promise.all([listEmployees(), listPeriods(), fresh ? null : getDayPlan(params.id)]);
    const date = query.tanggal ?? eachDay(addDays(today(), 1), addDays(today(), 14)).find(companyDay) ?? today();
    const blank = {
      name: query.nama ?? '', scope: query.karyawan ? 'employee' : 'unit', targets: [query.unit ?? query.karyawan].filter(Boolean),
      start_date: date, end_date: date, weekdays: [], effect: query.sebagai ?? 'libur', shortfall: 'pinjam',
    };
    return { employees, periods, plan, draft: plan ? structuredClone(plan) : fresh ? blank : null, balances: new Map(), worked: [], unit: query.unit ?? '' };
  },

  view({ plan, draft }, ctx, parts) {
    if (!draft) return empty('Pengaturan Tidak Ditemukan', 'Mungkin sudah dihapus.', { name: 'calendar', action: html`<a class="btn btn-quiet" href="#${LIST}">Ke Daftar Libur</a>` });
    return html`<form data-do="simpan" novalidate>
      <a class="crumb" href="#${LIST}">${icon('back', 'icon-sm')}Hari Libur</a>
      <div class="section-head"><h2>${plan ? plan.name : 'Atur Libur'}</h2>${plan && html`<button type="button" class="btn btn-danger btn-sm" data-do="hapus">${icon('trash')}Hapus</button>`}</div>
      <div class="columns is-roomy is-flush"><div>
        ${section('Untuk Siapa', '', parts.targets)}
        ${section('Kapan', '', html`<div class="stack"><div class="grid">${field({ name: 'start_date', type: 'date', label: 'Mulai', value: draft.start_date, required: true, span: 6, change: 'waktu' })}${field({ name: 'end_date', type: 'date', label: 'Sampai', value: draft.end_date, required: true, span: 6, change: 'waktu' })}</div>
          <div class="field"><span class="label">Hanya Hari <span class="opt">(opsional)</span></span><div class="chips">${WEEK.map((label, i) => html`<label class="chip is-small"><input type="checkbox" name="weekday" value="${i + 1}" ${draft.weekdays.includes(i + 1) && 'checked'} data-change="waktu">${label}</label>`)}</div><p class="hint">Kosongkan bila berlaku setiap hari di rentang itu.</p></div></div>`)}
        ${section('Diliburkan Sebagai', '', parts.effect)}
      </div><div>
        ${parts.preview}
        ${section('Nama Dan Pemberitahuan', '', html`<div class="stack">${field({ name: 'name', label: 'Nama', value: draft.name, required: true, maxlength: 80, placeholder: 'Contoh: Servis Mesin Molded', input: 'nama' })}
          ${toggle({ name: 'notify', label: 'Beri Tahu Karyawannya', checked: true, help: 'Yang terkena mendapat notifikasi berisi tanggalnya dan nama Anda sebagai pengatur.' })}</div>`)}${stamps(plan)}
      </div></div>
      <div class="form-foot"><a class="btn btn-quiet" href="#${LIST}">Batal</a><button class="btn">Simpan Libur</button></div></form>`;
  },

  parts: {
    targets({ draft, employees, unit }) {
      const picked = new Set(draft.targets);
      return html`<div class="stack"><div class="chips">${SCOPES.map(([value, label]) => html`<label class="chip"><input type="radio" name="scope" value="${value}" ${draft.scope === value && 'checked'} data-change="sasaran">${label}</label>`)}</div>
        ${draft.scope === 'unit' && (app.units.size ? html`<div class="picker" data-required="Pilih minimal satu unit."><div class="picker-list is-tree">${[...app.units.values()].map((u) => {
          const covered = u.ids.slice(1).some((id) => picked.has(id));
          return html`<label class="check" style="--depth:${u.depth}"><input type="checkbox" name="target" value="${u.id}" ${(picked.has(u.id) || covered) && 'checked'} ${covered && 'disabled'} data-change="pilih"><span>${u.name} <span class="muted">${employees.filter((e) => inUnit(e, u.id)).length} orang</span></span></label>`;
        })}</div></div><p class="error"></p>` : notice(html`Belum ada unit. Susun dulu di <a href="#/pengaturan/struktur">Struktur Organisasi</a>, atau pilih Orang Tertentu.`))}
        ${draft.scope === 'employee' && html`<div data-change="pilih">${employeePicker({ name: 'target', employees, selected: draft.targets, unit })}</div>`}</div>`;
    },

    effect: ({ draft }) => html`<div class="stack"><div class="options">${Object.entries(DAY_EFFECT).map(([key, { label, note }]) => html`<label class="check"><input type="radio" name="effect" value="${key}" ${draft.effect === key && 'checked'} data-change="sebagai"><span>${label}<small>${note}</small></span></label>`)}</div>
      ${draft.effect === 'potong_cuti' && select({ name: 'shortfall', label: 'Bila Saldo Cutinya Tidak Cukup', value: draft.shortfall, options: Object.entries(SHORTFALL), change: 'kurang' })}</div>`,

    preview(data) {
      const { draft, balances } = data;
      const people = chosenPeople(data);
      const days = changedDates(draft, companyDay);
      const worked = new Map(people.map((e) => [e.id, data.worked.filter((w) => w.employee_id === e.id && days.includes(w.work_date)).length]).filter(([, n]) => n));
      const cuts = draft.effect === 'potong_cuti';
      const rows = people.map((e) => ({ e, after: cuts && balances.has(e.id) && afterPlan(balances.get(e.id), days.length, draft.start_date) }));
      const short = rows.filter((r) => r.after?.short > 0);
      const rank = ({ e, after }) => (after?.short ?? 0) * 1000 + (worked.get(e.id) ?? 0);
      return html`<section class="section"><div class="section-head"><h2>Yang Terkena</h2><span class="muted">${people.length} orang${days.length > 0 && `, ${days.length} hari`}</span></div>
        <div class="stack">${warnings(data, days).map((text) => notice(text, { tone: 'warn', name: 'warn' }))}
          ${short.length > 0 && notice(html`Saldo cuti <b>${short.length} orang</b> tidak cukup. ${{ pinjam: 'Kurangnya tercatat sebagai pinjaman dari jatah berikutnya.', tanpa_upah: 'Hari kurangnya dipotong dari gaji.', libur: 'Hari kurangnya tetap dibayar.' }[draft.shortfall]}`, { name: 'palm' })}
          ${worked.size > 0 && notice(html`<b>${worked.size} orang</b> sudah tercatat masuk pada tanggal itu. Harinya menjadi masuk di hari libur: gaji pokok dan cutinya tidak dipotong, tunjangan hariannya mengikuti aturan hari libur.`, { tone: 'warn', name: 'warn' })}
          ${rows.length ? html`<div class="list is-scroll">${rows.sort((a, b) => rank(b) - rank(a)).map(({ e, after }) => html`<div class="row"><span class="row-main"><b>${e.full_name}</b><small>${[e.employee_no, app.units.get(e.unit_id)?.names.join(', ')].filter(Boolean).join(', ')}</small></span>
            ${worked.has(e.id) && html`<span class="nowrap text-bad">Masuk ${worked.get(e.id)} hari</span>`}
            ${after && !worked.has(e.id) && html`<span class="nowrap ${after.short ? 'text-bad' : 'muted'}">${after.waiting ? 'Belum berhak cuti' : after.short ? `Sisa ${after.left}, kurang ${after.short}` : `Sisa ${after.left} jadi ${after.left - days.length} hari`}</span>`}</div>`)}</div>`
            : html`<p class="muted">Belum ada yang dipilih.</p>`}</div></section>`;
    },
  },

  ready: (root, data, ctx) => data.draft && refresh(ctx),

  actions: {
    sasaran(el, ctx) {
      Object.assign(ctx.data.draft, { scope: el.value, targets: [] });
      ctx.part('targets');
      return refresh(ctx);
    },
    pilih(el, ctx) {
      const { draft } = ctx.data;
      if (draft.scope === 'employee') draft.targets = checkedValues(ctx.root, 'target');
      else {
        // Unit di dalam unit yang dipilih sudah ikut, jadi yang disimpan cukup induknya
        const chosen = new Set(draft.targets);
        if (el.checked) chosen.add(el.value);
        else chosen.delete(el.value);
        draft.targets = topUnits(app.units, chosen).map((u) => u.id);
        ctx.part('targets');
      }
      return refresh(ctx);
    },
    waktu(el, ctx) {
      const { draft } = ctx.data;
      const form = el.form.elements;
      if (form.end_date.value < form.start_date.value && el.name === 'start_date') form.end_date.value = form.start_date.value;
      Object.assign(draft, { start_date: form.start_date.value, end_date: form.end_date.value, weekdays: checkedValues(ctx.root, 'weekday').map(Number) });
      return refresh(ctx);
    },
    sebagai(el, ctx) {
      ctx.data.draft.effect = el.value;
      ctx.part('effect');
      return refresh(ctx);
    },
    kurang(el, ctx) {
      ctx.data.draft.shortfall = el.value;
      ctx.part('preview');
    },
    nama(el, { data: { draft } }) {
      draft.name = el.value;
    },
    async simpan(form, ctx) {
      const { draft, plan } = ctx.data;
      const d = validate(form, { end_date: (v) => (v.end_date < v.start_date ? 'Tidak boleh sebelum tanggal mulai.' : '') });
      if (!d) return;
      const people = chosenPeople(ctx.data);
      if (!changedDates(draft, companyDay).length) throw new AppError(draft.effect === 'masuk' ? 'Semua tanggal itu memang hari kerja.' : 'Semua tanggal itu memang bukan hari kerja.');
      await saveDayPlan({ id: plan?.id, name: d.name, scope: draft.scope, targets: draft.targets, start_date: draft.start_date, end_date: draft.end_date, weekdays: draft.weekdays, effect: draft.effect, shortfall: draft.shortfall, notify: d.notify });
      toast(`${d.name} berlaku untuk ${people.length} orang.`);
      ctx.go(LIST);
    },
    async hapus(el, ctx) {
      const { plan } = ctx.data;
      if (!await confirmDialog({ title: `Hapus ${plan.name}?`, body: 'Tanggalnya kembali mengikuti kalender perusahaan. Absensi, saldo cuti, dan lembur pada tanggal itu dihitung ulang, dan karyawannya diberi tahu.', yes: 'Hapus', danger: true })) return;
      await deleteDayPlan(plan.id, true);
      toast(`${plan.name} dihapus.`);
      ctx.go(LIST);
    },
  },
});

/** Hal yang perlu dipikirkan HR sebelum menyimpan */
function warnings({ draft, periods }, days) {
  const all = planDates(draft);
  const national = draft.effect === 'masuk' && days.filter((d) => app.holidays.get(d)?.kind === 'nasional');
  const closed = periods.filter((p) => p.status !== 'draft' && days.some((d) => d >= p.start_date && d <= p.end_date));
  return [
    all.length > 0 && !days.length && (draft.effect === 'masuk' ? 'Semua tanggal itu memang hari kerja, jadi tidak ada yang berubah.' : 'Semua tanggal itu memang bukan hari kerja, jadi tidak ada yang berubah.'),
    national?.length > 0 && html`${national.map(dayMonth).join(', ')} libur nasional. Yang bekerja di hari libur resmi berhak atas upah lembur, jadi pakai pengajuan lembur kecuali pertukaran harinya sudah disepakati.`,
    closed.length > 0 && html`Gaji ${listed(closed.map((p) => monthLong(p.period_month)))} sudah ditutup. Slipnya baru ikut berubah bila periodenya dibuka kembali lalu dihitung ulang.`,
  ].filter(Boolean);
}

/** Gambar ulang daftar yang terkena. Saldo cuti dan absensi yang sudah ada diambil hanya bila diperlukan. */
async function refresh(ctx) {
  const { data } = ctx;
  const { draft, plan } = data;
  const year = draft.start_date?.slice(0, 4);
  if (draft.effect === 'potong_cuti' && year && data.year !== year) {
    data.year = year;
    const own = plan?.effect === 'potong_cuti' && plan.start_date.startsWith(year) ? changedDates(plan, companyDay).length : 0;
    const before = new Set(own ? chosenPeople({ ...data, draft: plan }).map((e) => e.id) : []);
    // Pengaturan yang sedang diubah sudah memotong saldo; kembalikan dulu supaya tidak terhitung dua kali
    data.balances = new Map((await leaveBalances(+year)).map((b) => [b.employee_id, { ...b, remaining: b.remaining + (before.has(b.employee_id) ? own : 0) }]));
  }
  const { start_date: from, end_date: to } = draft;
  const range = draft.effect !== 'masuk' && from && from <= today() && to >= from ? `${from} ${to}` : '';
  if (data.range !== range) {
    data.range = range;
    const rows = range ? await clockedIn(from, to) : [];
    if (data.range === range) data.worked = rows; // tanggalnya belum diganti lagi selagi menunggu
  }
  if (ctx.root.isConnected) ctx.part('preview');
}
