// Jam kerja: jadwal biasa per hari, jadwal khusus berentang tanggal (misalnya bulan puasa), dan aturan absen

import { $, $$, html, paint } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { addDays } from '../../core/date.js';
import { clockText, dateRange, dateShort, duration, listed } from '../../core/format.js';
import { app } from '../../core/store.js';
import { buildDays, groupDays, span, toMinutes } from '../../domain/workday.js';
import { deleteSchedule, saveSchedule, saveSettings } from '../../services/settings.js';
import { confirmDialog } from '../../ui/dialog.js';
import { field, readForm, section, toggle, validate } from '../../ui/form.js';
import { help, icon } from '../../ui/icon.js';
import { empty, notice, pill } from '../../ui/parts.js';
import { pick, setValue } from '../../ui/pick.js';
import { planRail } from '../../ui/rail.js';
import { toast } from '../../ui/toast.js';
import { stamps } from '../../ui/trail.js';
import { settingsPage } from './layout.js';

const DAYS = [[1, 'Senin'], [2, 'Selasa'], [3, 'Rabu'], [4, 'Kamis'], [5, 'Jumat'], [6, 'Sabtu'], [7, 'Minggu']];
const TIMES = [['work_start', 'Masuk'], ['lunch_start', 'Istirahat'], ['lunch_end', 'Selesai Istirahat'], ['work_end', 'Pulang']];
const BREAKS = ['water_1', 'water_2', 'water_3'];
const HOME = '/pengaturan/jam-kerja';

const regulars = () => app.schedules.filter((s) => !s.end_date);
const current = () => regulars().find((s) => s.start_date <= today());
const isFirst = (schedule) => regulars().at(-1).id === schedule.id;

export default settingsPage('jam-kerja', {
  load: ({ query }) => ({ draft: query.jadwal ? draftOf(query.jadwal) : null }),
  view: ({ draft }) => (draft ? editor(draft) : overview()),

  ready(root, { draft }) {
    if (draft) preview(root);
  },

  actions: {
    gambar: (el, ctx) => preview(ctx.root),
    samakan(el, ctx) {
      const form = $('form', ctx.root).elements;
      const source = DAYS.find(([n]) => form[`on_${n}`].checked)?.[0];
      if (!source) return;
      for (const [n] of DAYS) if (n !== source && form[`on_${n}`].checked) for (const [key] of TIMES) setValue(form[`${key}_${n}`], form[`${key}_${source}`].value);
      preview(ctx.root);
    },
    async simpan(form, ctx) {
      const { draft } = ctx.data;
      const d = validate(form, { end_date: (x) => (x.end_date < x.start_date ? 'Tidak boleh sebelum tanggal mulai.' : ''), ...timeRules(), ...breakRules() });
      if (!d) return;
      const days = daysOf(d);
      if (!Object.keys(days).length) {
        toast('Pilih minimal satu hari kerja.', { error: true });
        return;
      }
      await saveSchedule({ id: draft.id, name: draft.special ? d.name : 'Jadwal Biasa', start_date: d.start_date, end_date: draft.special ? d.end_date : null, days, water_breaks: BREAKS.map((n) => d[n]).filter(Boolean), water_break_minutes: Number(d.water_break_minutes) });
      toast(draft.special ? `Jadwal ${d.name} disimpan.` : `Jadwal biasa berlaku mulai ${dateShort(d.start_date)}.`);
      ctx.go(HOME);
    },
    async hapus(el, ctx) {
      const { draft } = ctx.data;
      if (!await confirmDialog({ title: `Hapus Jadwal ${draft.special ? draft.name : `Mulai ${dateShort(draft.start_date)}`}?`, body: 'Tanggal-tanggalnya kembali memakai jadwal biasa, dan absensinya dihitung ulang.', yes: 'Hapus Jadwal', danger: true })) return;
      await deleteSchedule(draft.id);
      toast('Jadwal dihapus.');
      ctx.go(HOME);
    },
    async aturan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      await saveSettings({ late_tolerance_minutes: Number(d.late_tolerance_minutes), auto_mark_absent: d.auto_mark_absent });
      toast('Aturan absen disimpan.');
      ctx.draw();
    },
  },
});

// Ringkasan ------------------------------------------------------------------------------------------------

const breaksText = (s) => (s.water_breaks.length && s.water_break_minutes ? `Water break ${listed(s.water_breaks.map((t) => clockText(t)))}, ${s.water_break_minutes} menit.` : 'Tanpa water break.');
const lunchText = (day) => (day.lunch ? `istirahat ${span(day.lunch.start, day.lunch.end)}` : 'tanpa istirahat');
const summary = (s) => groupDays(s.days).map(({ label, day }) => `${label} ${span(day.start, day.end)}, ${lunchText(day)}`).join('; ');

const week = (schedule) => html`<div class="list week">${groupDays(schedule.days).map(({ label, day }) => html`<div class="row"><b class="week-day">${label}</b><span class="row-main">${planRail(day)}</span>
  <span class="week-hours"><b>${span(day.start, day.end)}</b><small>${lunchText(day)}, ${duration(day.work)} kerja</small></span></div>`)}</div>
  <p class="hint" style="margin-top:1rem">${breaksText(schedule)}</p>`;

function overview() {
  const s = app.settings;
  const now = current();
  const date = today();
  const special = app.schedules.filter((x) => x.end_date);
  const others = regulars().filter((x) => x.id !== now.id);
  const state = (x) => (x.end_date < date ? pill('Selesai') : x.start_date > date ? pill('Akan Datang', 'izin') : pill('Sedang Berlaku', 'hadir'));
  return html`<div class="columns is-roomy"><div>
    <div class="section-head"><h2>Jadwal Biasa</h2><a class="btn btn-quiet btn-sm" href="#${HOME}?jadwal=biasa">${icon('edit')}Ubah Jadwal</a></div>
    ${week(now)}${stamps(now)}
    ${others.map((x) => html`<div style="margin-top:1.2rem">${notice(html`${x.start_date > date ? `Mulai ${dateShort(x.start_date)}` : `Jadwal lama${isFirst(x) ? '' : ` sejak ${dateShort(x.start_date)}`}`}: ${summary(x)}. ${!isFirst(x) && html`<a href="#${HOME}?jadwal=${x.id}">Buka</a>`}`, { name: 'history' })}</div>`)}

    <section class="section"><div class="section-head"><div style="display:flex;align-items:center;gap:.8rem"><h2>Jadwal Khusus</h2>${help('Menggantikan jadwal biasa pada rentang tanggalnya, misalnya selama bulan puasa. Setelah tanggalnya lewat, jam kerja kembali ke jadwal biasa dengan sendirinya.')}</div>
      <span style="display:flex;gap:.8rem;flex-wrap:wrap"><a class="btn btn-quiet btn-sm" href="#${HOME}?jadwal=khusus">${icon('plus')}Jadwal Lain</a><a class="btn btn-sm" href="#${HOME}?jadwal=puasa">${icon('plus')}Jadwal Puasa</a></span></div>
      ${special.length ? html`<div class="list">${special.map((x) => html`<a class="row" href="#${HOME}?jadwal=${x.id}"><span class="row-main"><b>${x.name}</b><small>${dateRange(x.start_date, x.end_date)}</small><small>${summary(x)}</small></span>${state(x)}${icon('right')}</a>`)}</div>`
      : empty('Belum Ada Jadwal Khusus', 'Buat jadwal puasa sebelum Ramadan supaya jam masuk, istirahat, dan pulangnya otomatis menyesuaikan.', { name: 'calendar' })}</section></div>

    <form data-do="aturan" novalidate>${section('Aturan Absen', 'Berlaku untuk semua jadwal.', html`<div class="grid">
      ${field({ name: 'late_tolerance_minutes', type: 'number', label: 'Toleransi Telat', value: s.late_tolerance_minutes, min: 0, max: 120, suffix: 'menit', span: 6, required: true, help: 'Masuk dalam batas ini tidak dianggap telat. Lewat dari batas, telat dihitung sejak jam masuk.' })}</div>
      <div style="margin-top:1.2rem">${toggle({ name: 'auto_mark_absent', label: 'Tandai Alfa Otomatis Setiap Malam', checked: s.auto_mark_absent, help: 'Pukul 23.55 WIB, karyawan yang akunnya sudah aktif tetapi tidak absen dan tidak punya pengajuan pada hari kerja itu ditandai alfa. Mulai berlaku sejak dinyalakan, tidak menyentuh hari-hari sebelumnya. Bila dimatikan, HR menandainya sendiri lewat Kehadiran, Tandai Alfa.' })}</div>
      <p style="margin-top:1.8rem"><button class="btn btn-quiet">Simpan Aturan</button></p>`)}</form></div>`;
}

// Form jadwal ----------------------------------------------------------------------------------------------------

/** Isi awal form. Jadwal baru berangkat dari jadwal biasa yang sedang berlaku. */
function draftOf(key) {
  const base = current();
  if (key === 'biasa') return { ...base, id: null, start_date: today() };
  if (key === 'khusus') return { ...base, id: null, special: true, name: '', start_date: '', end_date: '' };
  if (key === 'puasa') {
    const eid = [...app.holidays.values()].find((h) => h.kind === 'nasional' && /idul fitri/i.test(h.name) && h.holiday_date > today())?.holiday_date;
    const last = eid ? addDays(eid, -1) : '';
    return { ...base, id: null, special: true, fasting: true, name: `Ramadan ${(eid ?? today()).slice(0, 4)}`, start_date: last && addDays(last, -29), end_date: last, water_breaks: [] };
  }
  const saved = app.schedules.find((s) => s.id === key);
  return saved ? { ...saved, special: !!saved.end_date } : null;
}

function editor(d) {
  const time = (key, label, n) => {
    const value = d.hours[n]?.[key]?.slice(0, 5) ?? '';
    return html`<div class="tt-time"><span class="phone-only label">${label}</span>${pick('time', value, html`<input class="input input-sm" type="time" name="${key}_${n}" value="${value}" aria-label="${label}, ${DAYS[n - 1][1]}">`)}</div>`;
  };
  const title = d.special ? (d.id ? `Jadwal ${d.name}` : d.fasting ? 'Jadwal Puasa' : 'Jadwal Khusus') : d.id ? `Jadwal Biasa Mulai ${dateShort(d.start_date)}` : 'Ubah Jadwal Biasa';
  return html`<a class="crumb" href="#${HOME}">${icon('back', 'icon-sm')}Jam Kerja</a>
    <form data-do="simpan" data-change="gambar" novalidate>
      <div class="section-head"><h2>${title}</h2>${d.id && html`<button type="button" class="btn btn-danger btn-sm" data-do="hapus">${icon('trash')}Hapus</button>`}</div>
      ${d.fasting && html`<div style="margin:.4rem 0 2rem">${notice(`${d.start_date ? 'Tanggal diperkirakan dari Idul Fitri di Hari Libur, sesuaikan lagi setelah penetapan pemerintah. ' : ''}Ubah jamnya sesuai aturan perusahaan. Water break dikosongkan karena puasa, isi lagi bila tetap dipakai.`, { name: 'calendar' })}</div>`}
      <div class="grid" style="margin-top:1.4rem">
        ${d.special && field({ name: 'name', label: 'Nama Jadwal', value: d.name, required: true, maxlength: 60, placeholder: 'Contoh: Ramadan 2028' })}
        ${field({ name: 'start_date', type: 'date', label: d.special ? 'Dari Tanggal' : 'Berlaku Mulai', value: d.start_date, required: true, readonly: !d.special && !!d.id, span: 6, help: d.special ? '' : 'Absensi sebelum tanggal ini tetap memakai jadwal lama. Absensi sejak tanggal ini dihitung ulang dengan jadwal baru.' })}
        ${d.special && field({ name: 'end_date', type: 'date', label: 'Sampai Tanggal', value: d.end_date, required: true, span: 6 })}</div>
      <div class="timetable">
        <div class="tt-head"><span>Hari Kerja</span>${TIMES.map(([, label]) => html`<span>${label}</span>`)}<span></span></div>
        ${DAYS.map(([n, name]) => html`<div class="tt-row" data-day="${n}"><label class="check tt-day"><input type="checkbox" name="on_${n}" ${n in d.hours && 'checked'}><span>${name}</span></label>${TIMES.map(([key, label]) => time(key, label, n))}<div class="tt-plan" data-plan></div><p class="error" data-error></p></div>`)}</div>
      <p style="margin:1.2rem 0 2.6rem"><button type="button" class="link" data-do="samakan">Samakan Semua Dengan Hari Pertama</button></p>
      ${section('Water Break', 'Tetap dihitung sebagai jam kerja. Kosongkan bila tidak ada.', html`<div class="grid">
        ${BREAKS.map((name, i) => field({ name, type: 'time', label: `Water Break ${i + 1}`, value: d.water_breaks[i]?.slice(0, 5), span: 4 }))}
        ${field({ name: 'water_break_minutes', type: 'number', label: 'Lama', value: d.water_break_minutes, min: 5, max: 60, suffix: 'menit', span: 6, required: true })}</div>`)}
      ${d.id && stamps(d)}
      <div class="form-foot"><a class="btn btn-quiet" href="#${HOME}">Batal</a><button class="btn">Simpan Jadwal</button></div></form>`;
}

/** Jam setiap hari yang dicentang, dalam bentuk yang disimpan ke database */
const daysOf = (d) => Object.fromEntries(DAYS.filter(([n]) => d[`on_${n}`]).map(([n]) => [n, Object.fromEntries(TIMES.map(([key]) => [key, d[`${key}_${n}`] || null]))]));

function complaint({ work_start: start, lunch_start: lunch, lunch_end: resume, work_end: end }) {
  if (!start || !end) return 'Isi jam masuk dan pulang.';
  if (end <= start) return 'Jam pulang harus setelah jam masuk.';
  if (!lunch !== !resume) return 'Isi kedua jam istirahat, atau kosongkan keduanya.';
  return lunch && !(start < lunch && lunch < resume && resume < end) ? 'Istirahat harus berada di antara jam masuk dan pulang.' : '';
}

const timeRules = () => Object.fromEntries(DAYS.map(([n]) => [`work_start_${n}`, (d) => (d[`on_${n}`] ? complaint(daysOf(d)[n]) : '')]));

const breakRules = () => Object.fromEntries(BREAKS.map((name) => [name, (d) => {
  if (!d[name]) return '';
  const from = toMinutes(d[name]);
  const to = from + Number(d.water_break_minutes);
  const days = Object.entries(daysOf(d)).filter(([, h]) => !complaint(h));
  const clash = days.find(([, h]) => h.lunch_start && from < toMinutes(h.lunch_end) && to > toMinutes(h.lunch_start));
  if (clash) return `Bertabrakan dengan istirahat hari ${DAYS[clash[0] - 1][1]}.`;
  return days.some(([, h]) => from >= toMinutes(h.work_start) && to <= toMinutes(h.work_end)) ? '' : 'Harus di dalam jam kerja.';
}]));

/** Garis tiap hari mengikuti isian yang sedang diubah */
function preview(root) {
  const form = $('form', root);
  const d = readForm(form);
  const entered = daysOf(d);
  const valid = Object.fromEntries(Object.entries(entered).filter(([, h]) => !complaint(h)));
  const built = Object.keys(valid).length ? buildDays({ days: valid, water_breaks: BREAKS.map((n) => d[n]).filter(Boolean), water_break_minutes: Number(d.water_break_minutes) || 0 }) : {};
  for (const row of $$('[data-day]', root)) {
    const n = row.dataset.day;
    row.classList.toggle('is-off', !(n in entered));
    $$('input[type="time"]', row).forEach((el) => { el.disabled = !(n in entered); });
    $('[data-error]', row).textContent = n in entered ? complaint(entered[n]) : '';
    paint($('[data-plan]', row), built[n] ? html`${planRail(built[n])}<small>${duration(built[n].work)}</small>` : n in entered ? '' : html`<small>Libur</small>`);
  }
}
