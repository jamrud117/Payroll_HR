import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { diffDays } from '../core/date.js';
import { dayMonth } from '../core/format.js';
import { app, specialOn } from '../core/store.js';
import { DAY_EFFECT, holidayRule, HOLIDAY_RULE } from '../domain/status.js';
import { icon } from './icon.js';
import { panel, pill } from './parts.js';

/** Pengaturan libur yang mengenai saya dan belum lewat, satu baris per pengaturan */
function mine(date) {
  const plans = new Map();
  const ahead = [...app.days].filter(([key, d]) => key.startsWith(app.me.id) && d.day > date).map(([, d]) => d).sort((a, b) => a.day.localeCompare(b.day));
  for (const { day, effect, name } of ahead) {
    const plan = plans.get(`${name} ${effect}`);
    if (plan) plan.days += 1;
    else plans.set(`${name} ${effect}`, { date: day, title: name, tag: [DAY_EFFECT[effect].short, DAY_EFFECT[effect].tone], days: 1 });
  }
  return [...plans.values()];
}

const ruleTag = (h) => h.kind === 'cuti_bersama' && holidayRule(h) !== 'libur' && [HOLIDAY_RULE[holidayRule(h)].label, h.uses_quota ? 'cuti' : 'netral'];

/** Panel tanggal penting: libur terdekat, termasuk yang diatur khusus untuk saya, dan jadwal khusus (misalnya puasa) yang mulai dalam 60 hari */
export function agendaPanel(count = 4) {
  const date = today();
  const items = [
    ...mine(date),
    ...[...app.holidays.values()].filter((h) => h.holiday_date > date && !specialOn(h.holiday_date)).map((h) => ({ date: h.holiday_date, title: h.name, tag: ruleTag(h) })),
    ...app.schedules.filter((s) => s.end_date && s.start_date > date && diffDays(date, s.start_date) <= 60).map((s) => ({ date: s.start_date, title: `Mulai Jam Kerja ${s.name}`, href: '#/panduan' })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, count);
  if (!items.length) return '';
  return panel('Tanggal Penting', html`<div class="list">${items.map(({ date: at, title, tag, href, days }) => {
    const content = html`<span class="row-main"><b>${title}</b><small>${dayMonth(at)}${days > 1 && `, ${days} hari`}, ${diffDays(date, at)} hari lagi</small></span>${tag && pill(...tag)}`;
    return href ? html`<a class="row" href="${href}">${content}${icon('right')}</a>` : html`<div class="row">${content}</div>`;
  })}</div>`);
}
