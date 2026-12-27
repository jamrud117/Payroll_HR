import { $, html, paint } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { today } from '../core/clock.js';
import { decimal, rupiah } from '../core/format.js';
import { app, dayOn, daysPerWeek, holidayOn, isAdmin, isWorkday } from '../core/store.js';
import { overtimeMeal, summarizeOvertime } from '../domain/overtime.js';
import { span, timeValue, toMinutes } from '../domain/workday.js';
import { listEmployees } from '../services/employees.js';
import { submitOvertime } from '../services/requests.js';
import { checkbox, field, readForm, section, select, textarea, validate } from '../ui/form.js';
import { notice, pageHead } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { toast } from '../ui/toast.js';

const salaryOf = (id) => run(db.from('employee_salaries').select('*').eq('employee_id', id).maybeSingle());

function compute({ date, start, end, rest }) {
  if (!date || !start || !end) return null;
  const from = toMinutes(start);
  let to = toMinutes(end);
  if (to <= from) to += 1440;
  const holiday = !isWorkday(date);
  const day = dayOn(date);
  return { hours: Math.round((to - from - (Number(rest) || 0)) / 60 * 100) / 100, holiday, clash: !holiday && from < day.end && to > day.start, overnight: to > 1440 };
}

/** Lembur biasanya mulai saat jam pulang; di hari libur saat jam masuk */
const usualStart = (date) => timeValue(isWorkday(date) ? dayOn(date).end : dayOn(date).start);

export default {
  async load({ query }) {
    const [employees, salary] = await Promise.all([isAdmin() ? listEmployees() : null, salaryOf(app.me.id)]);
    return { employees, salary, date: query.tanggal || today() };
  },

  view({ employees, date }) {
    return html`
      ${pageHead('Pengajuan Lembur', { back: ['#/pengajuan/baru', 'Jenis Pengajuan'], note: 'Jenis hari dan jumlah jam dihitung otomatis dari kalender kerja.' })}
      <form data-do="kirim" data-change="hitung" novalidate>
        ${employees && section('Karyawan', 'HR bisa mengisi untuk karyawan lain.', select({ name: 'employee', label: 'Diajukan Untuk', value: app.me.id, options: employees.map((e) => [e.id, `${e.full_name} (${e.employee_no})${e.id === app.me.id ? ' - Saya' : ''}`]), change: 'gaji' }))}
        ${section('Waktu Lembur', 'Lembur paling lama 4 jam sehari dan 18 jam seminggu di hari kerja.', html`
          <div class="grid">
            ${field({ name: 'date', type: 'date', label: 'Tanggal', required: true, value: date, span: 6 })}
            ${field({ name: 'rest', type: 'number', label: 'Istirahat', value: 0, min: 0, max: 240, suffix: 'menit', inputmode: 'numeric', span: 6, help: 'Waktu istirahat selama lembur, misalnya makan malam. Dikurangkan dari jam lembur.' })}
            ${field({ name: 'start', type: 'time', label: 'Mulai', required: true, value: usualStart(date), span: 6 })}
            ${field({ name: 'end', type: 'time', label: 'Selesai', required: true, span: 6 })}
          </div>
          <div data-estimate style="margin-top:16px"></div>`)}
        ${section('Pekerjaan', '', html`<div class="stack">${textarea({ name: 'reason', label: 'Pekerjaan Yang Dilemburkan', required: true, placeholder: 'Contoh: menyelesaikan order yang harus dikirim besok' })}
          ${isAdmin() && checkbox({ name: 'approve', label: 'Langsung Setujui', note: 'Berlaku untuk pengajuan yang Anda isikan bagi karyawan lain.' })}</div>`)}
        <div class="form-foot"><a class="btn btn-quiet" href="#/pengajuan/baru">Batal</a><button class="btn">Kirim Pengajuan</button></div>
      </form>`;
  },

  ready: (root, data) => estimate(root, data),

  actions: {
    hitung(form, ctx, event) {
      const { date, start } = form.elements;
      if (event.target === date && date.value) {
        if (start.value === usualStart(ctx.data.date)) setValue(start, usualStart(date.value));
        ctx.data.date = date.value;
      }
      estimate(ctx.root, ctx.data);
    },
    async gaji(el, ctx) {
      ctx.data.salary = await salaryOf(el.value);
      estimate(ctx.root, ctx.data);
    },
    async kirim(form, ctx) {
      const data = validate(form, {
        end: (d) => {
          const c = compute(d);
          return c && c.hours < 0.25 ? 'Durasi lembur minimal 15 menit.' : c?.clash ? 'Bertabrakan dengan jam kerja.' : '';
        },
      });
      if (!data) return;
      const row = await submitOvertime({
        p_date: data.date, p_start: data.start, p_end: data.end, p_reason: data.reason, p_break_minutes: Number(data.rest) || 0,
        p_employee: data.employee || app.me.id, p_approve: data.approve ?? false,
      });
      toast(row.status === 'approved' ? 'Lembur dicatat dan disetujui.' : 'Pengajuan terkirim. Anda akan diberi tahu saat diputuskan.');
      ctx.go(`/pengajuan/overtime/${row.id}`);
    },
  },
};

function estimate(root, { salary }) {
  const c = compute(readForm($('form', root)));
  const target = $('[data-estimate]', root);
  if (!c || c.hours <= 0) {
    paint(target, '');
    return;
  }
  const { date } = readForm($('form', root));
  const policy = app.settings.payroll_policy;
  const kind = c.holiday ? (holidayOn(date)?.name ? `hari libur (${holidayOn(date).name})` : 'hari libur') : 'hari kerja';
  if (c.clash) {
    paint(target, notice(`Jam ini bertabrakan dengan jam kerja ${span(dayOn(date).start, dayOn(date).end)}.`, { tone: 'bad', name: 'alert' }));
    return;
  }
  const value = salary && summarizeOvertime([{ hours: c.hours, day_type: c.holiday ? 'holiday' : 'weekday' }], { basic_salary: +salary.basic_salary, position_allowance: +salary.position_allowance }, policy, daysPerWeek(date));
  const limit = !c.holiday && c.hours > 4;
  paint(target, notice(html`<div><b>${decimal(c.hours)} jam</b> di ${kind}${c.overnight ? ', selesai keesokan harinya' : ''}.</div>
    ${value && value.hourly > 0 && html`<div>Perkiraan ${rupiah(value.overtime + value.holidayWork + value.holidayOT)}, upah sejam ${rupiah(value.hourly)}. Uang makan ${rupiah(overtimeMeal(c.hours, policy))}.</div>`}
    ${limit && html`<div>Melebihi batas 4 jam sehari untuk hari kerja (UU 27/2026 Pasal 116).</div>`}`, { tone: limit ? 'warn' : '', name: limit ? 'warn' : 'overtime' }));
}
