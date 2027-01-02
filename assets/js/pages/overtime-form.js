import { $, html, paint } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { today } from '../core/clock.js';
import { addDays } from '../core/date.js';
import { decimal, monthLong, rupiah } from '../core/format.js';
import { app, dayOn, holidayOn, isAdmin, isWorkday, loadDays } from '../core/store.js';
import { mealCount } from '../domain/overtime.js';
import { span, timeValue, toMinutes } from '../domain/workday.js';
import { listEmployees } from '../services/employees.js';
import { hourlyOf, weighOn } from '../services/payroll.js';
import { myRequests, submitOvertime } from '../services/requests.js';
import { listRules, rulesAt } from '../services/rules.js';
import { showApprovers } from '../ui/approvers.js';
import { checkbox, field, readForm, section, select, textarea, validate } from '../ui/form.js';
import { board, notice, pageHead, panel, requestPill } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { planRail } from '../ui/rail.js';
import { toast } from '../ui/toast.js';

const salaryOf = (id) => run(db.from('employee_salaries').select('*').eq('employee_id', id).maybeSingle());

function compute({ date, start, end, rest, employee = app.me.id }) {
  if (!date || !start || !end) return null;
  const from = toMinutes(start);
  let to = toMinutes(end);
  if (to <= from) to += 1440;
  const holiday = !isWorkday(date, employee);
  const day = dayOn(date);
  return { hours: Math.round((to - from - (Number(rest) || 0)) / 60 * 100) / 100, holiday, clash: !holiday && from < day.end && to > day.start, overnight: to > 1440 };
}

/** Lembur biasanya mulai saat jam pulang; di hari libur saat jam masuk */
const usualStart = (date) => timeValue(isWorkday(date) ? dayOn(date).end : dayOn(date).start);

export default {
  async load({ query }) {
    const [employees, salary, mine, versions] = await Promise.all([isAdmin() ? listEmployees() : null, salaryOf(app.me.id), myRequests(), listRules(),
      isAdmin() && loadDays(addDays(today(), -60), addDays(today(), 60))]);
    return { employees, salary, versions, date: query.tanggal || today(), mine: mine.filter((r) => r.kind === 'overtime') };
  },

  view({ employees, date, versions }) {
    const { max_day: day, max_week: week, limit } = rulesAt(versions, date).rules.overtime;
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
      <div data-approvers></div>
      <div data-day></div>
      <div data-month></div>
      ${panel('Ketentuan', html`<ul class="tips">${limit !== 'off' && html`<li>Di hari kerja paling lama ${decimal(day)} jam sehari dan ${decimal(week)} jam seminggu.</li>`}<li>Lembur di akhir pekan dan hari libur memakai tarif hari libur.</li><li>Lembur dibayar setelah disetujui, di gaji periode yang sedang berjalan.</li></ul>`)}`, 'form');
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
  const who = values.employee || app.me.id;
  showApprovers(root, who, 'lembur');
  paint($('[data-estimate]', root), estimate(compute(values), values.date, holidayOn(values.date, who)?.name, data));
  if (!values.date) return;
  const day = dayOn(values.date);
  const holiday = holidayOn(values.date, who);
  const working = isWorkday(values.date, who);
  paint($('[data-day]', root), panel(working ? 'Jam Kerja Hari Itu' : 'Bukan Hari Kerja', working
    ? html`${planRail(day)}<p style="margin-top:.6rem"><b>${span(day.start, day.end)}</b>${day.lunch && `, istirahat ${span(day.lunch.start, day.lunch.end)}`}. Lembur dihitung di luar jam ini.</p>`
    : html`<p>${holiday ? `${holiday.name}. ` : ''}Semua jam dihitung sebagai lembur hari libur.</p>`));
  const self = who === app.me.id;
  const rows = data.mine.filter((r) => r.work_date.startsWith(values.date.slice(0, 7)) && ['pending', 'approved'].includes(r.status));
  paint($('[data-month]', root), self ? panel(`Lembur ${monthLong(values.date)}`, rows.length
    ? html`<p class="figure">${decimal(rows.reduce((t, r) => t + +r.hours, 0))} <small>jam diajukan</small></p><div class="list" style="margin-top:1rem">${rows.slice(0, 5).map((r) => html`<a class="row" href="${r.link}"><span class="row-main"><b>${r.when}</b><small>${r.amount}</small></span>${requestPill(r.status)}</a>`)}</div>`
    : html`<p>Belum ada lembur yang Anda ajukan pada bulan ini.</p>`) : '');
}

function estimate(c, date, holiday, { salary, versions }) {
  if (!c || c.hours <= 0) return '';
  if (c.clash) return notice(`Jam ini bertabrakan dengan jam kerja ${span(dayOn(date).start, dayOn(date).end)}.`, { tone: 'bad', name: 'alert' });
  const { rules } = rulesAt(versions, date);
  const { max_day: most, limit, meal_amount: meal } = rules.overtime;
  const kind = c.holiday ? `hari libur${holiday ? ` (${holiday})` : ''}` : 'hari kerja';
  const hourly = salary ? hourlyOf(salary, rules) : 0;
  const weight = weighOn(c.hours, c.holiday ? 'holiday' : 'weekday', date, rules);
  const over = !c.holiday && limit !== 'off' && most > 0 && c.hours > most;
  return notice(html`<div><b>${decimal(c.hours)} jam</b> di ${kind}${c.overnight ? ', selesai keesokan harinya' : ''}.</div>
    ${hourly > 0 && html`<div>Perkiraan ${rupiah((weight.first + weight.rest) * hourly)}, yaitu ${decimal(weight.first + weight.rest)} jam x ${rupiah(hourly)}. Uang makan ${rupiah(mealCount(c.hours, rules.overtime) * meal)}.</div>`}
    ${over && html`<div>Melebihi batas ${decimal(most)} jam sehari untuk hari kerja${limit === 'block' ? ', jadi akan ditolak' : ''}.</div>`}`, { tone: over ? 'warn' : '', name: over ? 'warn' : 'overtime' });
}
