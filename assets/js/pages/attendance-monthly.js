import { html } from '../core/dom.js';
import { thisMonth, today } from '../core/clock.js';
import { weekday } from '../core/date.js';
import { dayMonth, monthLong, timeOf } from '../core/format.js';
import { holidayOn, isAdmin, isWorkday } from '../core/store.js';
import { STATUS } from '../domain/status.js';
import { monthlyAttendance } from '../services/attendance.js';
import { exportAttendance } from '../services/exports.js';
import { optionList, searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { empty, mark, monthStepper, pageHead } from '../ui/parts.js';
import { attendanceTabs } from './attendance-daily.js';

const DAYS = ['', 'S', 'S', 'R', 'K', 'J', 'S', 'M'];
const TOTALS = [
  ['H', 'Hadir', (s) => s.hadir + s.setengah_hari], ['Tlt', 'Telat', (s) => s.late_count], ['I', 'Izin', (s) => s.izin], ['S', 'Sakit', (s) => s.sakit],
  ['C', 'Cuti', (s) => s.cuti + s.cuti_khusus + s.cuti_pengganti], ['D', 'Dinas Dan Training', (s) => s.dinas + s.training], ['A', 'Alfa', (s) => s.alfa], ['Jam', 'Jam Kerja', (s) => Math.round(s.work_minutes / 60)],
];

export default {
  tables: ['attendance'],

  async load({ query }) {
    const data = await monthlyAttendance(query.bulan || thisMonth());
    return { ...data, departments: [...new Set(data.people.map((p) => p.department).filter(Boolean))].sort() };
  },

  view: ({ month, departments }, { state }, parts) => html`
    ${pageHead('Kehadiran', { actions: html`<button class="btn btn-quiet" data-do="unduh">${icon('download')}Unduh Excel</button>${isAdmin() && html`<a class="btn btn-quiet" href="#/kehadiran/alfa?bulan=${month}">${icon('userx')}Tandai Alfa</a>`}` })}
    ${attendanceTabs('rekap')}
    <div class="filters">${monthStepper(month)}${searchBox({ value: state.q, placeholder: 'Cari Karyawan', input: 'cari' })}
      ${departments.length > 1 && html`<select class="input input-sm" aria-label="Departemen" data-change="departemen">${optionList([['', 'Semua Departemen'], ...departments], state.dept)}</select>`}</div>
    ${parts.table}
    <p class="legend">${['hadir', 'setengah_hari', 'izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti', 'dinas', 'training', 'alfa'].map((k) => html`<span>${mark(STATUS[k].letter, STATUS[k].tone)}${STATUS[k].label}</span>`)}<span>${mark('H', 'telat')}Hadir, Telat</span></p>`,

  parts: {
    table({ people, dates, month }, { state }) {
      const words = (state.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const rows = people.filter((p) => (!state.dept || p.department === state.dept) && words.every((w) => `${p.full_name} ${p.employee_no}`.toLowerCase().includes(w)));
      if (!rows.length) return empty('Tidak Ada Karyawan', `Belum ada data untuk ${monthLong(month)}.`, { name: 'presence' });
      const now = today();
      return html`<div class="table-wrap"><table class="matrix"><thead><tr><th class="who">Karyawan</th>
        ${dates.map((d) => html`<th class="${isWorkday(d) ? '' : 'off'} ${d === now && 'today'}" title="${holidayOn(d)?.name}">${DAYS[weekday(d)]}<br>${+d.slice(8)}</th>`)}
        ${TOTALS.map(([label, title], i) => html`<th class="sum ${i === 0 && 'sum-first'}" title="${title}">${label}</th>`)}</tr></thead>
        <tbody>${rows.map((p) => html`<tr><td class="who">${isAdmin() ? html`<a href="#/karyawan/${p.id}">${p.full_name}</a>` : p.full_name}</td>
          ${dates.map((d) => cell(d, p.days[d]))}
          ${TOTALS.map(([, , get], i) => html`<td class="sum ${i === 0 && 'sum-first'}">${get(p.total) || html`<span class="muted">-</span>`}</td>`)}</tr>`)}</tbody></table></div>`;
    },
  },

  actions: {
    bulan: (el, ctx) => (el.dataset.value ?? el.value) && ctx.setQuery({ bulan: el.dataset.value ?? el.value }),
    cari(el, ctx) {
      ctx.state.q = el.value;
      ctx.part('table');
    },
    departemen(el, ctx) {
      ctx.state.dept = el.value;
      ctx.part('table');
    },
    unduh: (el, ctx) => exportAttendance(ctx.data),
  },
};

function cell(date, day) {
  const off = !isWorkday(date) && 'off';
  if (!day) return html`<td class="${off}"></td>`;
  const [status, late, clockIn, clockOut] = day;
  const s = STATUS[status];
  const title = `${dayMonth(date)}: ${s.label}${clockIn ? `, ${timeOf(clockIn)} - ${timeOf(clockOut)}` : ''}${late ? `, telat ${late} menit` : ''}`;
  return html`<td class="${off}" title="${title}">${mark(s.letter, late > 0 ? 'telat' : s.tone)}</td>`;
}

