import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { diffDays } from '../core/date.js';
import { dayMonth } from '../core/format.js';
import { app } from '../core/store.js';
import { holidayRule, HOLIDAY_RULE } from '../domain/status.js';
import { icon } from './icon.js';
import { panel, pill } from './parts.js';

/** Panel tanggal penting: libur terdekat, dan jadwal khusus (misalnya puasa) yang mulai dalam 60 hari */
export function agendaPanel(count = 4) {
  const date = today();
  const items = [
    ...[...app.holidays.values()].filter((h) => h.holiday_date > date).map((h) => ({ date: h.holiday_date, title: h.name, rule: h.kind === 'cuti_bersama' && holidayRule(h) })),
    ...app.schedules.filter((s) => s.end_date && s.start_date > date && diffDays(date, s.start_date) <= 60).map((s) => ({ date: s.start_date, title: `Mulai Jam Kerja ${s.name}`, href: '#/panduan' })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, count);
  if (!items.length) return '';
  return panel('Tanggal Penting', html`<div class="list">${items.map(({ date: at, title, rule, href }) => {
    const content = html`<span class="row-main"><b>${title}</b><small>${dayMonth(at)}, ${diffDays(date, at)} hari lagi</small></span>${rule && rule !== 'libur' && pill(HOLIDAY_RULE[rule].label, rule === 'masuk' ? 'netral' : 'cuti')}`;
    return href ? html`<a class="row" href="${href}">${content}${icon('right')}</a>` : html`<div class="row">${content}</div>`;
  })}</div>`);
}
