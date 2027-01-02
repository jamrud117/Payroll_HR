import { html } from '../core/dom.js';
import { thisMonth, today } from '../core/clock.js';
import { weekday } from '../core/date.js';
import { dayMonth, monthLong, timeOf } from '../core/format.js';
import { app, holidayOn, inUnit, isAdmin, isWorkday } from '../core/store.js';
import { STATUS } from '../domain/status.js';
import { monthlyAttendance } from '../services/attendance.js';
import { exportAttendance } from '../services/exports.js';
import { searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { empty, mark, monthStepper, pageHead } from '../ui/parts.js';
import { letterhead, printDocument } from '../ui/print.js';
import { unitFilter } from '../ui/unit.js';
import { attendanceTabs } from './attendance-daily.js';

const DAYS = ['', 'S', 'S', 'R', 'K', 'J', 'S', 'M'];
const TOTALS = [
  ['H', 'Hadir', (s) => s.hadir + s.setengah_hari], ['Tlt', 'Telat', (s) => s.late_count], ['I', 'Izin', (s) => s.izin], ['S', 'Sakit', (s) => s.sakit],
  ['C', 'Cuti', (s) => s.cuti + s.cuti_khusus + s.cuti_pengganti], ['D', 'Dinas Dan Training', (s) => s.dinas + s.training], ['A', 'Alfa', (s) => s.alfa], ['Jam', 'Jam Kerja', (s) => Math.round(s.work_minutes / 60)],
];

const LEGEND = html`<p class="legend">${['hadir', 'setengah_hari', 'izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti', 'dinas', 'training', 'alfa'].map((k) => html`<span>${mark(STATUS[k].letter, STATUS[k].tone)}${STATUS[k].label}</span>`)}<span>${mark('H', 'telat')}Hadir, Telat</span></p>`;

export default {
  tables: ['attendance', 'day_plans'],

  load: ({ query }) => monthlyAttendance(query.bulan || thisMonth()),

  view: ({ month }, { state }, parts) => html`
    ${pageHead('Kehadiran', { actions: html`<button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak</button><button class="btn btn-quiet" data-do="unduh">${icon('download')}Unduh Excel</button>${isAdmin() && html`<a class="btn btn-quiet" href="#/kehadiran/alfa?bulan=${month}">${icon('userx')}Tandai Alfa</a>`}` })}
    ${attendanceTabs('rekap')}
    <div class="filters">${monthStepper(month)}${searchBox({ value: state.q, placeholder: 'Cari Karyawan', input: 'cari' })}
      ${unitFilter(state.unit, 'unit')}</div>
    ${parts.table}
    ${LEGEND}`,

  parts: {
    table(data, { state }) {
      const rows = shown(data, state);
      return rows.length ? html`<div class="table-wrap">${matrix(rows, data.dates)}</div>` : empty('Tidak Ada Karyawan', `Belum ada data untuk ${monthLong(data.month)}.`, { name: 'presence' });
    },
  },

  actions: {
    bulan: (el, ctx) => (el.dataset.value ?? el.value) && ctx.setQuery({ bulan: el.dataset.value ?? el.value }),
    cari(el, ctx) {
      ctx.state.q = el.value;
      ctx.part('table');
    },
    unit(el, ctx) {
      ctx.state.unit = el.value;
      ctx.part('table');
    },
    unduh: (el, { data, state }) => exportAttendance({ ...data, people: shown(data, state) }),
    cetak: (el, { data, state }) => printDocument(html`<div class="doc">${letterhead(html`<h2>Rekap Absensi</h2><p>${monthLong(data.month)}${state.unit && `, ${app.units.get(state.unit)?.name}`}</p>`)}
      ${matrix(shown(data, state), data.dates)}${LEGEND}</div>`, `Rekap Absensi ${monthLong(data.month)}`, { wide: true }),
  },
};

/** Karyawan yang cocok dengan penyaring */
function shown({ people }, { q = '', unit }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return people.filter((p) => inUnit(p, unit) && words.every((w) => `${p.full_name} ${p.employee_no}`.toLowerCase().includes(w)));
}

function matrix(rows, dates) {
  const now = today();
  return html`<table class="matrix"><thead><tr><th class="who">Karyawan</th>
    ${dates.map((d) => html`<th class="${isWorkday(d, null) ? '' : 'off'} ${d === now && 'today'}" title="${holidayOn(d, null)?.name}">${DAYS[weekday(d)]}<br>${+d.slice(8)}</th>`)}
    ${TOTALS.map(([label, title], i) => html`<th class="sum ${i === 0 && 'sum-first'}" title="${title}">${label}</th>`)}</tr></thead>
    <tbody>${rows.map((p) => html`<tr><td class="who">${isAdmin() ? html`<a href="#/karyawan/${p.id}">${p.full_name}</a>` : p.full_name}</td>
      ${dates.map((d) => cell(d, p.days[d], p.id))}
      ${TOTALS.map(([, , get], i) => html`<td class="sum ${i === 0 && 'sum-first'}">${get(p.total) || html`<span class="muted">-</span>`}</td>`)}</tr>`)}</tbody></table>`;
}

function cell(date, day, employee) {
  const off = !isWorkday(date, employee) && 'off';
  if (!day) return html`<td class="${off}" title="${off && holidayOn(date, employee)?.name}"></td>`;
  const [status, late, clockIn, clockOut] = day;
  const s = STATUS[status];
  const title = `${dayMonth(date)}: ${s.label}${clockIn ? `, ${timeOf(clockIn)} - ${timeOf(clockOut)}` : ''}${late ? `, telat ${late} menit` : ''}`;
  return html`<td class="${off}" title="${title}">${mark(s.letter, late > 0 ? 'telat' : s.tone)}</td>`;
}

