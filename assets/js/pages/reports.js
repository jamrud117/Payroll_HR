import { html } from '../core/dom.js';
import { thisMonth } from '../core/clock.js';
import { decimal, monthLong, rupiah } from '../core/format.js';
import { app } from '../core/store.js';
import { LEVELS } from '../domain/units.js';
import { monthlyAttendance } from '../services/attendance.js';
import { leaveBalances, listEmployees, listFullEmployees } from '../services/employees.js';
import { bpjsSheet, exportAttendance, exportEmployees, exportLeave, exportOvertime, exportSheets, payrollSheet, taxSheet, transferSheet } from '../services/exports.js';
import { listPeriods, listSlips, monthlyOvertime } from '../services/payroll.js';
import { help, icon } from '../ui/icon.js';
import { empty, monthStepper, pageHead } from '../ui/parts.js';
import { unitLabel } from '../ui/unit.js';

const sum = (rows, get) => rows.reduce((total, row) => total + get(row), 0);

export default {
  tables: [],

  async load({ query }) {
    const month = query.bulan || thisMonth();
    const [attendance, overtime, periods] = await Promise.all([monthlyAttendance(month), monthlyOvertime(month), listPeriods()]);
    return { month, attendance, overtime, period: periods.find((p) => p.period_month.startsWith(month)) };
  },

  view({ month, attendance, overtime, period }, { state }) {
    const levels = Object.keys(LEVELS).filter((level) => [...app.units.values()].some((u) => u.level === +level));
    const level = levels.includes(state.level) ? state.level : levels.includes('2') ? '2' : levels[0];
    const year = month.slice(0, 4);
    const row = (name, title, note, action, disabled) => html`<div class="row"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${title}</b><small>${note}</small></span><button class="btn btn-quiet btn-sm" data-do="${action}" ${disabled && 'disabled'}>${icon('download')}Unduh</button></div>`;
    const noPeriod = `Periode gaji ${monthLong(month)} belum dibuka.`;
    return html`
      ${pageHead('Laporan', { note: 'Semua laporan diunduh sebagai Excel untuk bulan yang dipilih.' })}
      <div class="filters">${monthStepper(month)}</div>
      <section class="section" style="margin-top:2.2rem"><div class="section-head"><h2>Per ${LEVELS[level] ?? 'Unit'}</h2>${levels.length > 1 && html`<div class="chips">${levels.map((l) => html`<button type="button" class="chip is-small" data-do="tingkat" data-value="${l}" aria-pressed="${l === level}">${LEVELS[l]}</button>`)}</div>`}</div>${perUnit(attendance.people, overtime.rows, +level)}</section>
      <div class="columns is-even">
        <section class="section"><div class="section-head"><h2>Penggajian</h2></div><div class="list">
          ${row('payroll', 'Payroll', period ? 'Rincian pendapatan dan potongan setiap karyawan' : noPeriod, 'payroll', !period)}
          ${row('bank', 'Daftar Transfer Bank', 'Nomor rekening dan jumlah yang ditransfer', 'transfer', !period)}
          ${row('shield', 'Iuran BPJS', 'Bagian karyawan dan bagian perusahaan', 'bpjs', !period)}
          ${row('file', 'PPh Pasal 21', 'Penghasilan bruto, tarif, dan pajak yang dipotong', 'pajak', !period)}</div></section>
        <section class="section"><div class="section-head"><h2>Kehadiran Dan Karyawan</h2></div><div class="list">
          ${row('attendance', 'Rekap Absensi', 'Status setiap tanggal dan totalnya', 'absensi', !attendance.people.length)}
          ${row('overtime', 'Lembur', `${overtime.rows.length} pengajuan pada bulan ini`, 'lembur', !overtime.rows.length)}
          ${row('palm', 'Saldo Cuti', `Jatah, terpakai, dipinjam, dan sisa tahun ${year}`, 'cuti')}
          ${row('people', 'Data Karyawan', 'Data kerja, pribadi, dan gaji. Bisa diimpor lagi setelah diubah', 'karyawan')}</div></section>
      </div>`;
  },

  actions: {
    bulan: (el, ctx) => (el.dataset.value ?? el.value) && ctx.setQuery({ bulan: el.dataset.value ?? el.value }),
    tingkat(el, ctx) {
      ctx.state.level = el.dataset.value;
      ctx.draw();
    },
    absensi: (el, { data }) => exportAttendance(data.attendance),
    lembur: (el, { data }) => exportOvertime(data.overtime),
    payroll: (el, { data }) => slipReport('Payroll', payrollSheet, data),
    transfer: (el, { data }) => slipReport('Daftar Transfer Gaji', transferSheet, data),
    bpjs: (el, { data }) => slipReport('Iuran BPJS', bpjsSheet, data),
    pajak: (el, { data }) => slipReport('PPh 21', taxSheet, data),
    async cuti(el, { data }) {
      const year = +data.month.slice(0, 4);
      const [employees, balances] = await Promise.all([listEmployees(), leaveBalances(year)]);
      return exportLeave(year, employees, balances);
    },
    karyawan: async () => exportEmployees(await listFullEmployees()),
  },
};

const slipReport = async (name, build, { month, period }) => exportSheets(`${name} ${monthLong(month)}`, [build(period, await listSlips(period.id))]);

/** Satu baris per unit di tingkat yang dipilih. Yang ditempatkan di atas tingkat itu dikumpulkan di satu baris. */
function perUnit(people, overtime, level) {
  if (!people.length) return empty('Belum Ada Data', '', { name: 'report' });
  const unitAt = (id) => app.units.get(id)?.ids.map((x) => app.units.get(x)).find((u) => u.level === level);
  const nameOf = ({ unit_id: id }) => (unitAt(id) ? unitLabel(unitAt(id)) : `Tanpa ${LEVELS[level] ?? 'Unit'}`);
  const names = [...new Set(people.map(nameOf))].sort((a, b) => a.localeCompare(b));
  const approved = overtime.filter((r) => r.status === 'approved');
  const rows = names.map((name) => summarize(name, people.filter((p) => nameOf(p) === name), approved.filter((r) => nameOf(r.employee) === name)));
  const cells = (r) => html`<td class="num">${r.people}</td><td class="num">${r.rate == null ? '-' : `${decimal(r.rate)}%`}</td><td class="num">${r.late}</td><td class="num">${r.away}</td><td class="num">${r.absent}</td><td class="num medium-only">${r.missing}</td><td class="num">${decimal(r.hours)}</td><td class="num">${rupiah(r.value)}</td>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr><th>${LEVELS[level] ?? 'Unit'}</th><th class="num">Karyawan</th><th class="num"><span style="display:inline-flex;gap:.6rem;align-items:center">Kehadiran ${help('Hari hadir, setengah hari, dinas, dan training dibagi seluruh hari kerja yang sudah ada catatannya.')}</span></th><th class="num">Telat</th><th class="num">Izin, Sakit, Cuti</th><th class="num">Alfa</th><th class="num medium-only">Tanpa Catatan</th><th class="num">Jam Lembur</th><th class="num">Nilai Lembur</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr><td>${r.name}</td>${cells(r)}</tr>`)}</tbody><tfoot><tr><td>Total</td>${cells(summarize('', people, approved))}</tr></tfoot></table></div>`;
}

function summarize(name, members, overtime) {
  const add = (...keys) => sum(members, (p) => keys.reduce((t, k) => t + p.total[k], 0));
  const present = add('hadir', 'setengah_hari', 'dinas', 'training');
  const away = add('izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti');
  const absent = add('alfa');
  const recorded = present + away + absent;
  return {
    name, people: members.length, rate: recorded ? Math.round(present / recorded * 1000) / 10 : null, late: add('late_count'), away, absent, missing: add('missing_days'),
    hours: sum(overtime, (r) => +r.hours), value: sum(overtime, (r) => r.value ?? 0),
  };
}
