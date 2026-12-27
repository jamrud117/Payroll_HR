import { html } from '../core/dom.js';
import { minuteOf, today } from '../core/clock.js';
import { addDays } from '../core/date.js';
import { dateLong, timeOf } from '../core/format.js';
import { app } from '../core/store.js';
import { timeValue } from '../domain/workday.js';
import { attendanceOf } from '../services/attendance.js';
import { submitCorrection } from '../services/requests.js';
import { field, section, textarea, validate } from '../ui/form.js';
import { attendancePill, notice, pageHead } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const input = (timestamp) => (timestamp ? timeValue(minuteOf(timestamp)) : '');

export default {
  async load({ query }) {
    const date = query.tanggal && query.tanggal <= today() ? query.tanggal : today();
    const [record] = await attendanceOf(app.me.id, date, date);
    return { date, record };
  },

  view({ date, record: r }) {
    return html`
      ${pageHead('Koreksi Absen', { back: ['#/pengajuan/baru', 'Jenis Pengajuan'], note: 'Untuk jam yang lupa dicatat atau salah. Jam baru berlaku setelah disetujui.' })}
      <form data-do="kirim" novalidate>
        ${section('Tanggal', 'Paling lama 31 hari ke belakang.', html`
          ${field({ name: 'date', type: 'date', label: 'Tanggal Absen', required: true, value: date, max: today(), min: addDays(today(), -31), change: 'tanggal' })}
          <div style="margin-top:14px">${notice(r?.clock_in ? html`Tercatat ${dateLong(date)}: masuk ${timeOf(r.clock_in)}, pulang ${r.clock_out ? timeOf(r.clock_out) : 'belum ada'}. ${attendancePill(r, app.leaveTypes)}` : `Belum ada jam absen pada ${dateLong(date)}.`, { name: 'clock' })}</div>`)}
        ${section('Jam Yang Benar', 'Kosongkan jam yang sudah benar.', html`<div class="grid">
          ${field({ name: 'in', type: 'time', label: 'Jam Masuk', value: input(r?.clock_in), span: 6 })}
          ${field({ name: 'out', type: 'time', label: 'Jam Pulang', value: input(r?.clock_out), span: 6 })}</div>`)}
        ${section('Alasan', '', textarea({ name: 'reason', label: 'Kenapa Perlu Dikoreksi', required: true, placeholder: 'Contoh: HP tertinggal di loker saat pulang' }))}
        <div class="form-foot"><a class="btn btn-quiet" href="#/absensi">Batal</a><button class="btn">Kirim Koreksi</button></div>
      </form>`;
  },

  actions: {
    tanggal: (el, ctx) => el.value && ctx.setQuery({ tanggal: el.value }),
    async kirim(form, ctx) {
      const { record } = ctx.data;
      const data = validate(form, {
        in: (d) => (!d.in && !record?.clock_in ? 'Isi jam masuk.' : ''),
        out: (d) => (!d.in && !d.out ? 'Isi salah satu jam.' : ''),
      });
      if (!data) return;
      const changed = (value, old) => (value && value !== input(old) ? value : null);
      const clockIn = changed(data.in, record?.clock_in);
      const clockOut = changed(data.out, record?.clock_out);
      if (!clockIn && !clockOut) {
        toast('Jamnya masih sama dengan yang tercatat.', { error: true });
        return;
      }
      const row = await submitCorrection({ p_date: data.date, p_clock_in: clockIn, p_clock_out: clockOut, p_reason: data.reason });
      toast('Koreksi terkirim. Anda akan diberi tahu saat diputuskan.');
      ctx.go(`/pengajuan/correction/${row.id}`);
    },
  },
};
