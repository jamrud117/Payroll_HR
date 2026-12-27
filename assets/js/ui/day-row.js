import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dayMonth, timeOf } from '../core/format.js';
import { app } from '../core/store.js';
import { attendancePill, pill } from './parts.js';
import { miniRail } from './rail.js';

/** Satu hari di daftar absensi ringkas: tanggal, garis hari, jam, dan status yang perlu diperhatikan */
export function dayRow(date, r) {
  const open = r?.clock_in && !r.clock_out;
  const time = r?.clock_in && (open ? `Masuk ${timeOf(r.clock_in)}` : `${timeOf(r.clock_in)} - ${timeOf(r.clock_out)}`);
  const status = !r ? date < today() && pill('Tanpa Catatan')
    : r.status !== 'hadir' ? attendancePill(r, app.leaveTypes) : r.late_minutes > 0 && pill(`Telat ${r.late_minutes} mnt`, 'telat');
  return html`<div class="row day-row"><span class="row-date">${dayMonth(date)}</span>${r?.notes && !r.clock_in ? html`<span class="muted">${r.notes}</span>` : miniRail(r, { date, live: open && date === today() })}<span class="day-time">${time}</span><span class="day-status">${status}</span></div>`;
}
