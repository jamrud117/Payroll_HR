import { $, html, paint } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { today } from '../core/clock.js';
import { decimal, monthLong, rupiah } from '../core/format.js';
import { app, dayOn, daysPerWeek, holidayOn, isAdmin, isWorkday } from '../core/store.js';
import { overtimeMeal, summarizeOvertime } from '../domain/overtime.js';
import { span, timeValue, toMinutes } from '../domain/workday.js';
import { listEmployees } from '../services/employees.js';
import { myRequests, submitOvertime } from '../services/requests.js';
import { checkbox, field, readForm, section, select, textarea, validate } from '../ui/form.js';
import { board, notice, pageHead, panel, requestPill } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { planRail } from '../ui/rail.js';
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
    const [employees, salary, mine] = await Promise.all([isAdmin() ? listEmployees() : null, salaryOf(app.me.id), myRequests()]);
    return { employees, salary, date: query.tanggal || today(), mine: mine.filter((r) => r.kind === 'overtime') };
  },

  view({ employees, date }) {
    return board(html`
      ${pageHead('Pengajuan Lembur', { back: ['#/pengajuan/baru', 'Jenis Pengajuan'], note: 'Jenis hari dan jumlah jam dihitung otomatis dari kalender kerja.' })}
      <form data-do="kirim" data-change="hitung" novalidate>
        ${employees && section('Karyawan', 'HR bisa mengisi untuk karyawan lain.', select({ name: 'employee', label: 'Diajukan Untuk', value: app.me.id, options: employees.map((e) => [e.id, `${e.full_name} (${e.employee_no})${e.id === app.me.id ? ' - Saya' : ''}`]), change: 'gaji' }))}
        ${section('Waktu Lembur', '', html`
          <div class="grid">
            ${field({ name: 'date', type: 'date', label: 'Tanggal', required: true, value: date, span: 6 })}
            ${field({ name: 'rest', type: 'number', label: 'Istirahat', value: 0, min: 0, max: 240, suffix: 'menit', inputmode: 'numeric', span: 6, help: 'Waktu istirahat selama lembur, misalnya makan malam. Dikurangkan dari jam lembur.' })}
            ${field({ name: 'start', type: 'time', label: 'Mulai', required: true, value: usualStart(date), span: 6 })}
            ${field({ name: 'end', type: 'time', label: 'Selesai', required: true, span: 6 })}
          </div>
          <div data-estimate style="margin-top:1.6rem"></div>`)}
        ${section('Pekerjaan', '', html`<div class="stack">${textarea({ name: 'reason', label: 'Pekerjaan Yang Dilemburkan', required: true, placeholder: 'Contoh: menyelesaikan order yang harus dikirim besok' })}
          ${isAdmin() && checkbox({ name: 'approve', label: 'Langsung Setujui', note: 'Berlaku untuk pengajuan yang Anda isikan bagi karyawan lain.' })}</div>`)}
        <div class="form-foot"><a class="btn btn-quiet" href="#/pengajuan/baru">Batal</a><button class="btn">Kirim Pengajuan</button></div>
      </form>`, html`
      <div data-day></div>
      <div data-month></div>
      ${panel('Ketentuan', html`<ul class="tips"><li>Di hari kerja paling lama 4 jam sehari dan 18 jam seminggu.</li><li>Lembur di akhir pekan dan hari libur memakai tarif hari libur.</li><li>Lembur dibayar setelah disetujui, di gaji periode yang sedang berjalan.</li></ul>`)}`, 'form');
  },

  ready: (root, data) => refresh(root, data),

  actions: {
    hitung(form, ctx, event) {
      const { date, start } = form.elements;
      if (event.target === date && date.value) {
        if (start.value === usualStart(ctx.data.date)) setValue(start, usualStart(date.value));
        ctx.data.date = date.value;
      }
      refresh(ctx.root, ctx.data);
    },
    async gaji(el, ctx) {
      ctx.data.salary = await salaryOf(el.value);
      refresh(ctx.root, ctx.data);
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

function refresh(root, data) {
  const values = readForm($('form', root));
  paint($('[data-estimate]', root), estimate(compute(values), values.date, data.salary));
  if (!values.date) return;
  const day = dayOn(values.date);
  const holiday = holidayOn(values.date);
  paint($('[data-day]', root), panel(isWorkday(values.date) ? 'Jam Kerja Hari Itu' : 'Bukan Hari Kerja', isWorkday(values.date)
    ? html`${planRail(day)}<p style="margin-top:.6rem"><b>${span(day.start, day.end)}</b>${day.lunch && `, istirahat ${span(day.lunch.start, day.lunch.end)}`}. Lembur dihitung di luar jam ini.</p>`
    : html`<p>${holiday ? `${holiday.name}. ` : ''}Semua jam dihitung sebagai lembur hari libur.</p>`));
  const self = (values.employee || app.me.id) === app.me.id;
  const rows = data.mine.filter((r) => r.work_date.startsWith(values.date.slice(0, 7)) && ['pending', 'approved'].includes(r.status));
  paint($('[data-month]', root), self ? panel(`Lembur ${monthLong(values.date)}`, rows.length
    ? html`<p class="figure">${decimal(rows.reduce((t, r) => t + +r.hours, 0))} <small>jam diajukan</small></p><div class="list" style="margin-top:1rem">${rows.slice(0, 5).map((r) => html`<a class="row" href="${r.link}"><span class="row-main"><b>${r.when}</b><small>${r.amount}</small></span>${requestPill(r.status)}</a>`)}</div>`
    : html`<p>Belum ada lembur yang Anda ajukan pada bulan ini.</p>`) : '');
}

function estimate(c, date, salary) {
  if (!c || c.hours <= 0) return '';
  if (c.clash) return notice(`Jam ini bertabrakan dengan jam kerja ${span(dayOn(date).start, dayOn(date).end)}.`, { tone: 'bad', name: 'alert' });
  const policy = app.settings.payroll_policy;
  const holiday = holidayOn(date)?.name;
  const kind = c.holiday ? `hari libur${holiday ? ` (${holiday})` : ''}` : 'hari kerja';
  const value = salary && summarizeOvertime([{ hours: c.hours, day_type: c.holiday ? 'holiday' : 'weekday' }], { basic_salary: +salary.basic_salary, position_allowance: +salary.position_allowance }, policy, daysPerWeek(date));
  const limit = !c.holiday && c.hours > 4;
  return notice(html`<div><b>${decimal(c.hours)} jam</b> di ${kind}${c.overnight ? ', selesai keesokan harinya' : ''}.</div>
    ${value && value.hourly > 0 && html`<div>Perkiraan ${rupiah(value.overtime + value.holidayWork + value.holidayOT)}, upah sejam ${rupiah(value.hourly)}. Uang makan ${rupiah(overtimeMeal(c.hours, policy))}.</div>`}
    ${limit && html`<div>Melebihi batas 4 jam sehari untuk hari kerja (UU 27/2026 Pasal 116).</div>`}`, { tone: limit ? 'warn' : '', name: limit ? 'warn' : 'overtime' });
}
