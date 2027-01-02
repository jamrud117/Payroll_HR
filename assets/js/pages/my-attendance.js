import { html } from '../core/dom.js';
import { thisMonth, today } from '../core/clock.js';
import { eachDay, monthEnd, monthStart } from '../core/date.js';
import { dayMonth, duration, monthLong, number, timeOf } from '../core/format.js';
import { app, holidayOn, isWorkday, scheduleOn, specialOn } from '../core/store.js';
import { DAY_EFFECT, STATUS } from '../domain/status.js';
import { groupDays, span } from '../domain/workday.js';
import { attendanceOf, summaryOf } from '../services/attendance.js';
import { calendar } from '../ui/calendar.js';
import { icon } from '../ui/icon.js';
import { attendancePill, board, empty, monthStepper, pageHead, panel, pill, stat } from '../ui/parts.js';
import { miniRail } from '../ui/rail.js';
import { recorder } from '../ui/trail.js';

export default {
  tables: ['attendance'],

  async load({ query }) {
    const month = query.bulan || thisMonth();
    const [rows, summary] = await Promise.all([attendanceOf(app.me.id, monthStart(month), monthEnd(month)), summaryOf(app.me.id, monthStart(month), monthEnd(month))]);
    return { month, rows: new Map(rows.map((r) => [r.work_date, r])), summary };
  },

  view({ month, rows, summary: s }) {
    const last = month === thisMonth() ? today() : monthEnd(month);
    const from = monthStart(month) > app.me.join_date ? monthStart(month) : app.me.join_date;
    const days = month > thisMonth() ? [...rows.keys()].sort() : eachDay(from, last).filter((d) => rows.has(d) || isWorkday(d) || holidayOn(d)).reverse();
    return board(html`
      ${pageHead('Absensi Saya', { actions: html`${monthStepper(month)}<a class="btn btn-quiet" href="#/pengajuan/baru/koreksi">${icon('clock')}Koreksi Absen</a>` })}
      ${s && html`<dl class="stats" style="margin-bottom:2.6rem">
        ${stat('Hadir', s.hadir + s.setengah_hari, { unit: 'hari', dot: 'hadir' })}
        ${stat('Telat', s.late_count, { unit: s.late_minutes ? `kali, ${number(s.late_minutes)} mnt` : 'kali', dot: 'telat' })}
        ${stat('Izin', s.izin, { unit: 'hari', dot: 'izin' })}
        ${stat('Sakit', s.sakit, { unit: 'hari', dot: 'sakit' })}
        ${stat('Cuti', s.cuti + s.cuti_khusus + s.cuti_pengganti, { unit: 'hari', dot: 'cuti' })}
        ${stat('Alfa', s.alfa, { unit: 'hari', dot: 'alfa' })}
        ${stat('Jam Kerja', duration(s.work_minutes))}
      </dl>`}
      ${days.length ? html`<div class="table-wrap"><table class="table table-cards">
        <thead><tr><th>Tanggal</th><th style="width:34%">Jam Di Tempat</th><th>Masuk</th><th>Pulang</th><th>Status</th><th><span class="sr-only">Tindakan</span></th></tr></thead>
        <tbody>${days.map((d) => dayRow(d, rows.get(d)))}</tbody></table></div>`
        : empty('Belum Ada Catatan', `Absensi ${monthLong(month)} akan muncul di sini.`, { name: 'attendance' })}`, html`
      ${panel('Kalender', html`${calendar(month, { look: (d) => look(d, rows.get(d)) })}
        <p class="legend">${['hadir', 'telat', 'izin', 'sakit', 'cuti', 'dinas', 'alfa'].map((tone) => html`<span><i class="dot ${tone}"></i>${LEGEND[tone]}</span>`)}</p>`)}
      ${panel('Jam Kerja', html`<div class="list">${groupDays(scheduleOn(last).days).map(({ label, day }) => html`<div class="row"><span class="row-main"><b>${label}</b>${day.lunch && html`<small>Istirahat ${span(day.lunch.start, day.lunch.end)}</small>`}</span><b>${span(day.start, day.end)}</b></div>`)}</div>`)}`);
  },

  actions: {
    bulan: (el, ctx) => ctx.setQuery({ bulan: el.dataset.value ?? el.value }),
  },
};

const LEGEND = { hadir: 'Hadir', telat: 'Telat', izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti', dinas: 'Dinas', alfa: 'Alfa' };

/** Warna satu tanggal di kalender */
function look(date, r) {
  if (!r) return {};
  const late = r.late_minutes > 0;
  return { tone: late ? 'telat' : STATUS[r.status].tone, note: `${STATUS[r.status].label}${late ? `, telat ${r.late_minutes} menit` : ''}` };
}

function dayRow(date, r) {
  const holiday = holidayOn(date);
  if (!r) {
    const past = date < today();
    const special = specialOn(date);
    return html`<tr><td class="strong nowrap">${dayMonth(date)}</td><td class="wide muted">${(special ?? holiday)?.name}</td><td></td><td></td>
      <td class="up">${holiday ? pill(special ? DAY_EFFECT[special.effect].short : 'Libur', special && special.effect !== 'libur' ? DAY_EFFECT[special.effect].tone : undefined) : past ? pill('Tanpa Catatan', 'alfa') : pill('Belum Absen')}</td>
      <td class="actions">${!holiday && past && html`<a class="link" href="#/pengajuan/baru/koreksi?tanggal=${date}">Koreksi</a>`}</td></tr>`;
  }
  const forgotten = r.clock_in && !r.clock_out && date < today();
  return html`<tr><td class="strong nowrap">${dayMonth(date)}</td><td class="wide">${r.clock_in ? miniRail(r, { live: date === today() && !r.clock_out }) : r.notes && html`<span class="muted">${r.notes}</span>`}${recorder(r)}</td>
    <td data-label="Masuk">${r.clock_in && timeOf(r.clock_in)}</td><td data-label="Pulang">${forgotten ? html`<a class="link" href="#/pengajuan/baru/koreksi?tanggal=${date}">Belum Ada</a>` : r.clock_in && timeOf(r.clock_out)}</td>
    <td class="up">${attendancePill(r, app.leaveTypes)}</td><td class="actions">${(r.late_minutes > 0 || r.early_leave_minutes > 0) && html`<a class="link" href="#/pengajuan/baru/koreksi?tanggal=${date}">Koreksi</a>`}</td></tr>`;
}
