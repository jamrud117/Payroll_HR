import { html } from '../core/dom.js';
import { minuteOf, today } from '../core/clock.js';
import { addDays, eachDay } from '../core/date.js';
import { dateLong, dayMonth, timeOf } from '../core/format.js';
import { app, isWorkday } from '../core/store.js';
import { timeValue } from '../domain/workday.js';
import { attendanceOf } from '../services/attendance.js';
import { myRequests, submitCorrection } from '../services/requests.js';
import { showApprovers } from '../ui/approvers.js';
import { field, section, textarea, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { attendancePill, board, notice, pageHead, panel, requestPill } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const input = (timestamp) => (timestamp ? timeValue(minuteOf(timestamp)) : '');
const LIMIT = 31;

/** Hari kerja yang catatannya mungkin perlu dikoreksi, terbaru dulu */
function doubtful(records, requests) {
  const byDate = new Map(records.map((r) => [r.work_date, r]));
  const asked = new Set(requests.filter((r) => r.kind === 'correction' && r.status === 'pending').map((r) => r.work_date));
  const first = addDays(today(), -LIMIT) > app.me.join_date ? addDays(today(), -LIMIT) : app.me.join_date;
  return eachDay(first, addDays(today(), -1)).reverse().filter((d) => isWorkday(d) && !asked.has(d)).map((date) => {
    const r = byDate.get(date);
    if (!r) return { date, note: 'Tanpa catatan' };
    if (r.clock_in && !r.clock_out) return { date, note: `Masuk ${timeOf(r.clock_in)}, belum ada jam pulang` };
    return r.late_minutes > 0 ? { date, note: `Masuk ${timeOf(r.clock_in)}, telat ${r.late_minutes} menit` } : null;
  }).filter(Boolean);
}

export default {
  async load({ query }) {
    const date = query.tanggal && query.tanggal <= today() ? query.tanggal : today();
    const [records, requests] = await Promise.all([attendanceOf(app.me.id, addDays(today(), -LIMIT), today()), myRequests()]);
    const record = records.find((r) => r.work_date === date) ?? (date < addDays(today(), -LIMIT) ? (await attendanceOf(app.me.id, date, date))[0] : undefined);
    return { date, record, doubts: doubtful(records, requests), past: requests.filter((r) => r.kind === 'correction') };
  },

  view({ date, record: r, doubts, past }) {
    return board(html`
      ${pageHead('Koreksi Absen', { back: ['#/pengajuan/baru', 'Jenis Pengajuan'], note: 'Untuk jam yang lupa dicatat atau salah. Jam baru berlaku setelah disetujui.' })}
      <form data-do="kirim" novalidate>
        ${section('Tanggal', `Paling lama ${LIMIT} hari ke belakang.`, html`
          ${field({ name: 'date', type: 'date', label: 'Tanggal Absen', required: true, value: date, max: today(), min: addDays(today(), -LIMIT), change: 'tanggal' })}
          <div style="margin-top:1.4rem">${notice(r?.clock_in ? html`Tercatat ${dateLong(date)}: masuk ${timeOf(r.clock_in)}, pulang ${r.clock_out ? timeOf(r.clock_out) : 'belum ada'}. ${attendancePill(r, app.leaveTypes)}` : `Belum ada jam absen pada ${dateLong(date)}.`, { name: 'clock' })}</div>`)}
        ${section('Jam Yang Benar', 'Kosongkan jam yang sudah benar.', html`<div class="grid">
          ${field({ name: 'in', type: 'time', label: 'Jam Masuk', value: input(r?.clock_in), span: 6 })}
          ${field({ name: 'out', type: 'time', label: 'Jam Pulang', value: input(r?.clock_out), span: 6 })}</div>`)}
        ${section('Alasan', '', textarea({ name: 'reason', label: 'Kenapa Perlu Dikoreksi', required: true, placeholder: 'Contoh: HP tertinggal di loker saat pulang' }))}
        <div class="form-foot"><a class="btn btn-quiet" href="#/absensi">Batal</a><button class="btn">Kirim Koreksi</button></div>
      </form>`, html`
      <div data-approvers></div>
      ${panel('Mungkin Perlu Dikoreksi', doubts.length
        ? html`<div class="list">${doubts.slice(0, 6).map((d) => html`<button type="button" class="row" data-do="tanggal" data-value="${d.date}"><span class="row-main"><b>${dayMonth(d.date)}</b><small>${d.note}</small></span>${icon('right')}</button>`)}</div>`
        : html`<p>Catatan absensi Anda sebulan terakhir sudah lengkap.</p>`, ['#/absensi', 'Absensi Saya'])}
      ${past.length > 0 && panel('Koreksi Terakhir', html`<div class="list">${past.slice(0, 4).map((p) => html`<a class="row" href="${p.link}"><span class="row-main"><b>${p.when}</b><small>${p.amount}</small></span>${requestPill(p.status)}</a>`)}</div>`)}
      ${panel('Ketentuan', html`<ul class="tips"><li>Jam di absensi baru berubah setelah koreksinya disetujui.</li><li>Untuk tanggal yang lebih lama, minta HR mencatatnya lewat Catat Kehadiran.</li></ul>`)}`, 'form');
  },

  ready(root) {
    showApprovers(root, app.me.id, 'koreksi');
  },

  actions: {
    tanggal: (el, ctx) => (el.dataset.value ?? el.value) && ctx.setQuery({ tanggal: el.dataset.value ?? el.value }),
    async kirim(form, ctx) {
      const { record } = ctx.data;
      const data = validate(form, {
        in: (d) => (!d.in && !record?.clock_in ? 'Isi jam masuk.' : ''),
        out: (d) => (!d.in && !d.out ? 'Isi salah satu jam.' : ''),
      });
      if (!data) return;
      const changed = (value, old) => (value && value !== input(old) ? value : null);
      const clockIn = changed(data.in, record?.clock_in);
      const clockOut = changed(data.out, record?.clock_out);
      if (!clockIn && !clockOut) {
        toast('Jamnya masih sama dengan yang tercatat.', { error: true });
        return;
      }
      const row = await submitCorrection({ p_date: data.date, p_clock_in: clockIn, p_clock_out: clockOut, p_reason: data.reason });
      toast('Koreksi terkirim. Anda akan diberi tahu saat diputuskan.');
      ctx.go(`/pengajuan/correction/${row.id}`);
    },
  },
};
