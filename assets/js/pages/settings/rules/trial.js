// Coba hitung: melihat akibat aturan yang sedang diubah pada satu karyawan, sebelum disimpan

import { html } from '../../../core/dom.js';
import { thisMonth, today } from '../../../core/clock.js';
import { fullMonths } from '../../../core/date.js';
import { rupiah } from '../../../core/format.js';
import { daysPerWeek } from '../../../core/store.js';
import { calculatePayslip, FLAGS } from '../../../domain/payroll.js';
import { amountsOf } from '../../../services/payroll.js';
import { field, section, select } from '../../../ui/form.js';
import { empty, notice } from '../../../ui/parts.js';
import { slipTable } from '../../../ui/payslip.js';

const START = { hadir: 22, alfa: 0, telat: 0, lembur: 0, libur: 0 };

function result(rules, employee, values) {
  const { hadir, alfa, telat, lembur, libur } = Object.fromEntries(Object.entries({ ...START, ...values }).map(([k, v]) => [k, Number(v) || 0]));
  const days = { hadir, setengah_hari: 0, dinas: 0, training: 0, libur: libur > 0 ? 1 : 0 };
  const date = (n) => `${thisMonth()}-${String(n).padStart(2, '0')}`;
  // Lembur hari kerja dibagi 2 jam sehari, seperti yang biasa terjadi
  const overtime = Array.from({ length: Math.ceil(lembur / 2) }, (_, i) => ({ id: `k${i}`, work_date: date(i + 1), hours: Math.min(2, lembur - i * 2), pattern: 'workday' }));
  if (libur > 0) overtime.push({ id: 'libur', work_date: date(28), hours: libur, pattern: daysPerWeek(today()) < 6 ? 'holiday5' : 'holiday6' });
  return calculatePayslip({
    amounts: amountsOf(employee.salary), details: employee.details, rules, overtime, daysPerWeek: daysPerWeek(today()), months: fullMonths(employee.join_date, today()),
    summary: { ...days, paid: days, workdays: hadir + alfa, period_workdays: hadir + alfa, izin: 0, sakit: 0, cuti: 0, cuti_khusus: 0, cuti_pengganti: 0, alfa, unpaid_days: alfa, late_count: telat, late_minutes: telat * 15, premium_void: [] },
  });
}

const chosen = ({ employees, trial: values = {} }) => employees.find((e) => e.id === values.employee) ?? employees[0];

export function trial(rules, data, parts) {
  const { employees, trial: values = {} } = data;
  if (!employees.length) return empty('Belum Ada Gaji Yang Terisi', 'Isi gaji satu karyawan dulu, lalu coba di sini.', { name: 'calc' });
  const input = (name, label, suffix, max) => field({ name: `coba.${name}`, type: 'number', label, value: values[name] ?? START[name], min: 0, max, suffix, span: 4, change: 'coba' });
  return html`<div class="columns is-roomy is-flush"><div>${section('Coba Hitung', 'Memakai aturan yang sedang tampil, termasuk yang belum disimpan. Tidak ada slip yang berubah.', html`<div class="grid">
      ${select({ name: 'coba.employee', label: 'Karyawan', value: chosen(data).id, options: employees.map((e) => [e.id, `${e.full_name} (${e.employee_no})`]), change: 'coba' })}
      ${input('hadir', 'Hadir', 'hari', 31)}${input('alfa', 'Alfa', 'hari', 31)}${input('telat', 'Telat', 'kali', 31)}${input('lembur', 'Lembur Hari Kerja', 'jam', 90)}${input('libur', 'Lembur Hari Libur', 'jam', 24)}</div>`)}</div>
    <div class="form-section">${parts.trial}</div></div>`;
}

/** Hasilnya digambar sendiri, supaya isian yang sedang dipakai tidak ikut hilang */
export function trialResult({ draft, ...data }) {
  const employee = chosen(data);
  if (!employee) return '';
  const r = result(draft, employee, data.trial);
  const lines = (group) => r.lines.filter((l) => l.group === group && l.amount);
  return html`<div class="slip-paper is-plain"><div class="slip">${slipTable('Pendapatan', lines('income'), r.gross)}${slipTable('Potongan', lines('deduction'), r.totalDeductions)}
      <div class="slip-net"><b>Gaji Bersih</b><strong>${rupiah(r.net)}</strong></div></div></div>
    ${r.flags.length > 0 && html`<div style="margin-top:1.8rem">${notice(html`Karyawan ini ${r.flags.map((f) => FLAGS[f]).join(', dan ')}.`, { tone: 'warn', name: 'warn' })}</div>`}`;
}
