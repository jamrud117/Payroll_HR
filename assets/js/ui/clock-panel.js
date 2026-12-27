// Panel jam: jam server, keadaan hari kerja, tombol absen, dan garis hari

import { $, html, paint } from '../core/dom.js';
import { clockParts, everySecond, minuteOf, today } from '../core/clock.js';
import { dateLong, timeOf } from '../core/format.js';
import { app, dayOn, holidayOn, isWorkday, scheduleOn } from '../core/store.js';
import { describeDay, fromMinutes } from '../domain/workday.js';
import { HAS_CLOCK } from '../domain/status.js';
import { clockIn, clockOut } from '../services/attendance.js';
import { confirmDialog } from './dialog.js';
import { toast } from './toast.js';
import { dayRail, moveNeedle } from './rail.js';

const offToday = () => (isWorkday(today()) ? null : holidayOn(today()) ?? {});

const timeText = () => {
  const [h, m, s] = clockParts();
  return html`${h}.${m}<span>.${s}</span>`;
};

/** Bagian yang sama untuk layar masuk dan beranda */
export const clockFace = (day, off, schedule) => html`
  <p class="clock-date">${dateLong(today())}${schedule?.end_date && html`<span>Jadwal ${schedule.name}</span>`}</p>
  <p class="clock-time" data-clock>${timeText()}</p>
  <p class="clock-state" data-state>${describeDay(day, minuteOf(), off)}</p>`;

export function runClock(root, day, off) {
  let shown = '';
  return everySecond(() => {
    paint($('[data-clock]', root), timeText());
    const minute = minuteOf();
    const text = describeDay(day, minute, off);
    if (text !== shown) {
      shown = text;
      $('[data-state]', root).textContent = text;
      moveNeedle(root, day, minute);
    }
  });
}

function action(record) {
  if (record && !HAS_CLOCK.has(record.status) && record.status !== 'alfa') return '';
  if (!record?.clock_in) return html`<button class="btn ${offToday() && 'is-ghost'}" data-do="masuk">Absen Masuk</button>`;
  if (!record.clock_out) return html`<button class="btn" data-do="pulang">Absen Pulang</button>`;
  return html`<button class="btn is-ghost" data-do="pulang">Perbarui Jam Pulang</button>`;
}

export function clockPanel({ record, dots, note }) {
  const day = dayOn(today());
  const status = record?.leave_type && !record.clock_in ? app.leaveTypes.get(record.leave_type)?.name : null;
  return html`<section class="clock" aria-label="Absen Hari Ini">
    <div class="clock-top">
      <div>${clockFace(day, offToday(), scheduleOn(today()))}</div>
      <div class="clock-side">
        ${action(record)}
        <dl class="clock-marks">
          ${status && html`<div><dt>Status</dt><dd>${status}</dd></div>`}
          <div><dt>Masuk</dt><dd class="${record?.late_minutes > 0 && 'late'}">${timeOf(record?.clock_in)}</dd></div>
          <div><dt>Pulang</dt><dd>${timeOf(record?.clock_out)}</dd></div>
        </dl>
      </div>
    </div>
    <div class="clock-rail">${dayRail(day, {
      minute: minuteOf(),
      dots,
      record: record?.clock_in && { in: minuteOf(record.clock_in), out: record.clock_out ? minuteOf(record.clock_out) : null, late: record.late_minutes },
    })}</div>
    ${note && html`<div class="clock-note">${note}</div>`}
  </section>`;
}

export const clockReady = (root) => runClock($('.clock', root), dayOn(today()), offToday());

export const clockActions = {
  async masuk(el, ctx) {
    const row = await clockIn();
    toast(row.late_minutes > 0 ? `Absen masuk pukul ${timeOf(row.clock_in)}, telat ${row.late_minutes} menit.` : `Absen masuk tercatat pukul ${timeOf(row.clock_in)}.`);
    await ctx.reload();
  },
  async pulang(el, ctx) {
    const early = !offToday() && minuteOf() < dayOn(today()).end;
    if (early && !await confirmDialog({
      title: 'Absen Pulang Sekarang?',
      body: `Jam kerja selesai pukul ${fromMinutes(dayOn(today()).end)}. Kalau pulang nanti, Anda masih bisa memperbarui jamnya hari ini.`,
      yes: 'Absen Pulang',
    })) return;
    const row = await clockOut();
    toast(`Absen pulang tercatat pukul ${timeOf(row.clock_out)}.`);
    await ctx.reload();
  },
};
