// Kalender sebulan. Dipakai untuk memilih tanggal cuti, melihat absensi, dan mengatur hari libur.

import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { addMonths, eachDay, monthEnd, monthStart, weekday } from '../core/date.js';
import { dayMonth, monthLong } from '../core/format.js';
import { app, holidayOn, isWorkday } from '../core/store.js';
import { icon } from './icon.js';

const DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

/**
 * @param month  '2027-01'
 * @param look   (tanggal) => { tone, note, picked } untuk tanggal yang perlu ditandai
 * @param action nama tindakan saat tanggalnya diklik; tanpa ini kalender hanya untuk dibaca
 * @param move   nama tindakan untuk tombol pindah bulan
 * @param note   keterangan kecil di samping nama bulan
 * @param employee kalender milik siapa. Bawaannya pemakai sendiri; null berarti kalender perusahaan.
 */
export function calendar(month, { look, action, move, note, employee } = {}) {
  const days = eachDay(monthStart(month), monthEnd(month));
  const cells = [...Array(weekday(days[0]) - 1).fill(null), ...days];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const step = (n, name, label) => html`<button type="button" class="icon-btn" data-do="${move}" data-value="${addMonths(month, n)}" aria-label="${label}">${icon(name)}</button>`;
  return html`<div class="cal"><div class="cal-head"><b>${monthLong(month)}${note && html` <small>${note}</small>`}</b>${move && html`${step(-1, 'left', 'Bulan Sebelumnya')}${step(1, 'right', 'Bulan Berikutnya')}`}</div>
    <table aria-label="${monthLong(month)}"><thead><tr>${DAYS.map((d) => html`<th scope="col">${d}</th>`)}</tr></thead>
    <tbody>${weeks.map((week) => html`<tr>${week.map((date) => html`<td>${date && cell(date, look?.(date) ?? {}, action, employee)}</td>`)}</tr>`)}</tbody></table></div>`;
}

function cell(date, { tone, note, picked }, action, employee) {
  const holiday = holidayOn(date, employee);
  const text = [dayMonth(date), note ?? holiday?.name ?? app.holidays.get(date)?.name].filter(Boolean).join(': ');
  const cls = `cal-day ${holiday ? 'is-holiday' : isWorkday(date, employee) ? '' : 'is-off'} ${tone ?? ''} ${picked ? 'is-picked' : ''} ${date === today() ? 'is-today' : ''}`;
  return action ? html`<button type="button" class="${cls}" data-do="${action}" data-date="${date}" aria-pressed="${!!picked}" title="${text}" aria-label="${text}">${+date.slice(8)}</button>`
    : html`<span class="${cls}" title="${text}">${+date.slice(8)}</span>`;
}
