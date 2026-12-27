// Garis hari: hari kerja digambar sebagai penggaris jam, lengkap dengan water break, istirahat, dan jarum "sekarang".

import { html } from '../core/dom.js';
import { minuteOf, today } from '../core/clock.js';
import { fromMinutes } from '../domain/workday.js';
import { dayOn } from '../core/store.js';

const scale = (day) => (minute) => Math.max(0, Math.min(100, ((minute - day.from) / (day.to - day.from)) * 100)).toFixed(2);

const bar = (day, start, end, cls) => {
  const x = scale(day);
  return html`<span class="${cls}" style="--x:${x(start)}%;--w:${(x(end) - x(start)).toFixed(2)}%"></span>`;
};

const base = (day) => html`${bar(day, day.from, day.to, 'rail-seg outside')}${day.segments.map((s) => bar(day, s.start, s.end, `rail-seg ${s.kind}`))}`;

/** Batang kehadiran: bagian telat (oranye) dan jam di tempat (hijau) */
function presence(day, clockIn, clockOut, { late, until }) {
  if (clockIn == null) return '';
  const end = clockOut ?? until ?? clockIn + 6;
  return html`${late > 0 && bar(day, day.start, clockIn, 'rail-in late')}${bar(day, clockIn, Math.max(end, clockIn + 4), `rail-in ${clockOut == null && 'open'}`)}`;
}

/** Garis besar untuk panel jam. `dots` = jam masuk anggota tim, untuk HR dan atasan. */
export function dayRail(day, { minute, record, dots } = {}) {
  const x = scale(day);
  const minor = [];
  const major = [];
  for (let m = day.from; m <= day.to; m += 15) (m % 60 === 0 ? major : minor).push(m);
  const line = (m, top) => `M${x(m) * 10} ${top}V34`;
  const hours = major.filter((m) => m >= day.start && m <= day.end);
  return html`<div class="rail" role="img" aria-label="Jam kerja ${fromMinutes(day.start)} sampai ${fromMinutes(day.end)}">
    ${dots && html`<div class="rail-dots">${stack(day, dots)}</div>`}
    <div class="rail-track">
      <svg class="rail-ticks" viewBox="0 0 1000 34" preserveAspectRatio="none" aria-hidden="true">
        <path d="${minor.map((m) => line(m, m % 30 === 0 ? 26 : 29)).join('')}"/><path class="major" d="${major.map((m) => line(m, 23)).join('')}"/>
      </svg>
      ${base(day)}
      ${record && presence(day, record.in, record.out, { late: record.late, until: minute })}
      ${minute != null && html`<span class="rail-needle" data-needle style="--x:${x(minute)}%"></span>`}
    </div>
    <div class="rail-hours" aria-hidden="true">${hours.map((m) => html`<span style="--x:${x(m)}%">${fromMinutes(m).slice(0, 2)}</span>`)}</div>
  </div>`;
}

/** Tumpuk titik yang jam masuknya berdekatan supaya tidak saling menutupi */
function stack(day, dots) {
  const x = scale(day);
  const columns = new Map();
  return [...dots].sort((a, b) => a.minute - b.minute).map((dot) => {
    const column = Math.round(dot.minute / 5);
    const level = columns.get(column) ?? 0;
    columns.set(column, level + 1);
    return html`<i class="${dot.late && 'late'}" style="--x:${x(column * 5)}%;--y:${Math.min(level, 3) * 10 + 4}px" title="${dot.label}"></i>`;
  });
}

/** Garis kecil untuk baris tabel, mengikuti jam kerja pada tanggalnya */
export function miniRail(record, { live = false, date = record?.work_date ?? today() } = {}) {
  const day = dayOn(date);
  const minute = live ? minuteOf() : null;
  let out = record?.clock_out ? minuteOf(record.clock_out) : null;
  const start = record?.clock_in ? minuteOf(record.clock_in) : null;
  if (out != null && start != null && out < start) out = day.to;
  return html`<div class="rail-mini" aria-hidden="true">
    ${base(day)}${record && presence(day, start, out, { late: record.late_minutes, until: live ? minute : null })}
    ${live && html`<span class="rail-needle" data-needle style="--x:${scale(day)(minute)}%"></span>`}
  </div>`;
}

/** Garis jadwal tanpa catatan absen, untuk halaman pengaturan dan panduan */
export const planRail = (day) => html`<div class="rail-mini rail-plan" aria-hidden="true">${base(day)}</div>`;

export function moveNeedle(root, day, minute) {
  root.querySelectorAll('[data-needle]').forEach((el) => el.style.setProperty('--x', `${scale(day)(minute)}%`));
}
