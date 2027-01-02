// HR mencatat kehadiran untuk satu atau banyak karyawan: hadir, izin, sakit, cuti, dinas, sampai alfa

import { $, html, paint } from '../core/dom.js';
import { minuteOf, today } from '../core/clock.js';
import { diffDays, eachDay } from '../core/date.js';
import { dateRange, dateShort } from '../core/format.js';
import { app, dayOn, isWorkday, loadDays } from '../core/store.js';
import { HAS_CLOCK } from '../domain/status.js';
import { span, timeValue } from '../domain/workday.js';
import { attendanceOf, saveAttendance } from '../services/attendance.js';
import { listEmployees } from '../services/employees.js';
import { checkbox, checkedValues, field, readForm, section, textarea, validate } from '../ui/form.js';
import { setValue } from '../ui/pick.js';
import { employeePicker } from '../ui/picker.js';
import { board, notice, pageHead, pairs, panel } from '../ui/parts.js';
import { planRail } from '../ui/rail.js';
import { toast } from '../ui/toast.js';
import { stamps } from '../ui/trail.js';

const time = (ts) => (ts ? timeValue(minuteOf(ts)) : null);

export default {
  async load({ query }) {
    const date = query.tanggal || today();
    const [employees, record] = await Promise.all([listEmployees(), query.karyawan ? attendanceOf(query.karyawan, date, date) : [], loadDays(date, date)]);
    return { date, employees, picked: query.karyawan, record: record[0] };
  },

  view({ date, employees, picked, record }) {
    const day = dayOn(date);
    const current = record ? record.leave_type ?? record.status : 'hadir';
    const types = [...app.leaveTypes.values()].filter((t) => t.is_active);
    const main = types.filter((t) => t.attendance_status !== 'cuti_khusus');
    const special = types.filter((t) => t.attendance_status === 'cuti_khusus');
    const chip = (value, label) => html`<label class="chip"><input type="radio" name="kind" value="${value}" ${value === current && 'checked'} data-change="status">${label}</label>`;
    return board(html`
      ${pageHead('Catat Kehadiran', { back: ['#/kehadiran', 'Kehadiran'], note: 'Mengisi atau menimpa catatan pada tanggal yang dipilih. Setiap perubahan tercatat di Riwayat Perubahan.' })}
      <form data-do="simpan" data-input="ringkas" data-change="ringkas" novalidate>
        ${section('Status', 'Alfa memotong gaji dan menggugurkan premi kehadiran sesuai pengaturan payroll.', html`
          <div class="chips">${chip('hadir', 'Hadir')}${main.map((t) => chip(t.code, t.name))}${chip('alfa', 'Alfa')}</div>
          ${special.length > 0 && html`<p class="label" style="margin:1.6rem 0 .8rem">Cuti Khusus</p><div class="chips">${special.map((t) => chip(t.code, t.name))}</div>`}`)}
        ${section('Waktu', '', html`<div class="grid">
          ${field({ name: 'from', type: 'date', label: 'Mulai Tanggal', required: true, value: date, span: 6, change: 'mulai' })}
          ${field({ name: 'to', type: 'date', label: 'Sampai Tanggal', required: true, value: date, span: 6, change: 'sampai' })}
          <div data-schedule>${checkbox({ name: 'by_schedule', label: 'Pakai Jam Sesuai Jadwal', note: 'Jam masuk dan pulang mengikuti jadwal tiap tanggal, termasuk hari Jumat dan bulan puasa.', change: 'status' })}</div>
          <div class="c-6" data-clock>${field({ name: 'in', type: 'time', label: 'Jam Masuk', value: time(record?.clock_in) ?? timeValue(day.start) })}</div>
          <div class="c-6" data-clock>${field({ name: 'out', type: 'time', label: 'Jam Pulang', value: record ? time(record.clock_out) : timeValue(day.end), hint: 'Kosongkan bila belum pulang.' })}</div>
          <div data-half><span class="label">Tidak Masuk</span><div class="chips" style="margin-top:.7rem"><label class="chip"><input type="radio" name="half" value="pagi" ${record?.half_day_off !== 'siang' && 'checked'}>Pagi</label><label class="chip"><input type="radio" name="half" value="siang" ${record?.half_day_off === 'siang' && 'checked'}>Siang</label></div></div>
        </div>`)}
        ${section('Karyawan', 'Bisa lebih dari satu.', html`<div class="field">${employeePicker({ name: 'employees', employees, selected: picked ? [picked] : [] })}</div>`)}
        ${section('Keterangan', '', textarea({ name: 'notes', label: 'Catatan', optional: true, value: record?.notes }))}
        ${record?.request_id && notice('Catatan ini berasal dari pengajuan yang disetujui. Menyimpan perubahan akan melepasnya dari pengajuan itu.', { tone: 'warn', name: 'warn' })}
        ${stamps(record, { made: 'Dicatat' })}
        <div class="form-foot"><a class="btn btn-quiet" href="#/kehadiran?tanggal=${date}">Batal</a><button class="btn">Simpan Catatan</button></div>
      </form>`, html`<div data-recap></div>
      ${panel('Perlu Diketahui', html`<ul class="tips"><li>Catatan yang sudah ada pada tanggal itu ditimpa.</li><li>Rentang beberapa hari hanya mengisi hari kerja.</li><li>Untuk mencari hari yang belum punya catatan, pakai <a class="link" href="#/kehadiran/alfa">Tandai Alfa</a>.</li></ul>`)}`, 'form');
  },

  ready: (root) => adapt(root),

  actions: {
    status: (el, ctx) => adapt(ctx.root),
    ringkas: (form, ctx) => recap(ctx.root),
    mulai(el, ctx) {
      if (!el.value) return;
      const { to, in: from, out: until } = el.form.elements;
      // Jam yang belum diubah mengikuti jadwal tanggal yang baru dipilih
      const [old, next] = [dayOn(ctx.data.date), dayOn(el.value)];
      if (from.value === timeValue(old.start)) setValue(from, timeValue(next.start));
      if (until.value === timeValue(old.end)) setValue(until, timeValue(next.end));
      if (to.value < el.value || to.value === ctx.data.date) setValue(to, el.value);
      ctx.data.date = el.value;
      return bySchedule(ctx.root);
    },
    sampai: (el, ctx) => bySchedule(ctx.root),
    async simpan(form, ctx) {
      const data = validate(form, {
        to: (d) => (d.to < d.from ? 'Tidak boleh sebelum tanggal mulai.' : ''),
        in: (d) => (d.kind === 'hadir' && !d.by_schedule && !d.in ? 'Isi jam masuk.' : ''),
      });
      if (!data) return;
      const ids = checkedValues(form, 'employees');
      const n = await saveAttendance({
        p_employees: ids, p_from: data.from, p_to: data.to, p_kind: data.kind, p_clock_in: data.in || null, p_clock_out: data.out || null,
        p_half_day_off: data.kind === 'setengah_hari' ? data.half : null, p_notes: data.notes, p_by_schedule: data.by_schedule ?? false,
      });
      toast(`${n} catatan disimpan untuk ${ids.length} karyawan${data.from === data.to ? `, ${dateShort(data.from)}` : ''}.`);
      ctx.go(`/kehadiran?tanggal=${data.from}`);
    },
  },
};

/** Rentang beberapa hari: jam tiap hari bisa berbeda, jadi langsung ikuti jadwal */
async function bySchedule(root) {
  const { from, to, by_schedule: box } = $('form', root).elements;
  box.checked = to.value > from.value;
  adapt(root);
  // Hari libur tiap orang bisa berbeda, jadi jumlah catatannya dihitung ulang setelah kalendernya datang
  if (!from.value || !to.value || to.value < from.value) return;
  await loadDays(from.value, to.value);
  if (root.isConnected) recap(root);
}

/** Tampilkan hanya isian yang relevan dengan status terpilih */
function adapt(root) {
  const kind = $('input[name="kind"]:checked', root)?.value ?? 'hadir';
  const status = kind === 'hadir' || kind === 'alfa' ? kind : app.leaveTypes.get(kind).attendance_status;
  const box = $('[data-schedule]', root);
  box.hidden = !HAS_CLOCK.has(status);
  $('input', box).disabled = box.hidden;
  root.querySelectorAll('[data-clock]').forEach((el) => {
    el.hidden = box.hidden || $('input', box).checked;
    $('input', el).disabled = el.hidden;
  });
  $('[data-half]', root).hidden = status !== 'setengah_hari';
  recap(root);
}

/** Panel ringkasan: berapa catatan yang akan disimpan, dan untuk siapa */
function recap(root) {
  const form = $('form', root);
  const { from, to, kind, in: start, out: end, by_schedule: planned } = readForm(form);
  if (!from || !to || to < from || diffDays(from, to) > 100) return;
  const people = checkedValues(form, 'employees');
  const daysOf = (employee) => eachDay(from, to).filter((d) => isWorkday(d, employee) || (from === to && kind === 'hadir')).length;
  const counts = people.map(daysOf);
  const [least, most] = people.length ? [Math.min(...counts), Math.max(...counts)] : [daysOf(null), daysOf(null)];
  const label = { hadir: 'Hadir', alfa: 'Alfa' }[kind] ?? app.leaveTypes.get(kind).name;
  const day = dayOn(from);
  paint($('[data-recap]', root), html`${panel('Yang Akan Dicatat', html`<p class="figure">${counts.reduce((t, n) => t + n, 0)} <small>catatan</small></p>
    <div style="margin-top:1.4rem">${pairs([['Status', label], ['Tanggal', dateRange(from, to)], ['Hari Kerja', least === most ? `${most} hari` : `${least} sampai ${most} hari, tergantung libur tiap orang`], ['Karyawan', people.length ? `${people.length} orang` : 'Belum dipilih'],
      start !== undefined && ['Jam', [start, end].filter(Boolean).map((t) => t.replace(':', '.')).join(' - ')], planned && ['Jam', 'Sesuai jadwal']].filter(Boolean))}</div>`)}
    ${panel(`Jam Kerja ${dateShort(from)}`, html`${planRail(day)}<p style="margin-top:.6rem"><b>${span(day.start, day.end)}</b>${day.lunch && `, istirahat ${span(day.lunch.start, day.lunch.end)}`}</p>`)}`);
}
