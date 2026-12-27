// Satu form untuk semua jenis tidak masuk kerja: cuti, izin, sakit, setengah hari, dinas, dan cuti khusus

import { $, html, paint } from '../core/dom.js';
import { today } from '../core/clock.js';
import { diffDays, eachDay } from '../core/date.js';
import { dateShort, dayMonth, decimal } from '../core/format.js';
import { app, dayOn, holidayOn, isAdmin, isWorkday } from '../core/store.js';
import { fromMinutes, halfDay } from '../domain/workday.js';
import { leaveBalances, listEmployees } from '../services/employees.js';
import { ACCEPT, upload } from '../services/files.js';
import { submitLeave } from '../services/requests.js';
import { checkbox, field, readForm, section, select, setError, textarea, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { notice, pageHead } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { toast } from '../ui/toast.js';

export default {
  async load({ params, go }) {
    const type = app.leaveTypes.get(params.type);
    if (!type?.is_active) {
      go('/pengajuan/baru');
      return {};
    }
    const [employees, balances] = await Promise.all([isAdmin() ? listEmployees() : null, type.uses_quota ? leaveBalances(+today().slice(0, 4)) : []]);
    return { type, employees, balances };
  },

  view({ type, employees }) {
    if (!type) return '';
    const half = type.attendance_status === 'setengah_hari';
    const sick = type.attendance_status === 'sakit';
    return html`
      ${pageHead(type.name, { back: ['#/pengajuan/baru', 'Jenis Pengajuan'], note: type.description })}
      <form data-do="kirim" data-change="hitung" novalidate>
        ${employees && section('Karyawan', 'HR bisa mengisi untuk karyawan lain.', select({ name: 'employee', label: 'Diajukan Untuk', value: app.me.id, options: employees.map((e) => [e.id, `${e.full_name} (${e.employee_no})${e.id === app.me.id ? ' - Saya' : ''}`]) }))}
        ${section('Waktu', half ? 'Pilih tanggal dan bagian hari yang tidak masuk.' : 'Akhir pekan dan tanggal merah tidak dihitung.', html`
          <div class="grid">
            ${field({ name: 'start', type: 'date', label: half ? 'Tanggal' : 'Mulai Tanggal', required: true, value: today(), span: 6 })}
            ${!half && field({ name: 'end', type: 'date', label: 'Sampai Tanggal', required: true, value: today(), span: 6 })}
            ${half && html`<div class="field c-6"><span class="label">Tidak Masuk</span><div class="chips">
              <label class="chip"><input type="radio" name="half" value="pagi" checked>Pagi, Masuk&nbsp;<span data-half-in></span></label>
              <label class="chip"><input type="radio" name="half" value="siang">Siang, Pulang&nbsp;<span data-half-out></span></label></div></div>`}
          </div>
          <div data-count style="margin-top:16px"></div>`)}
        ${section('Keterangan', sick ? 'Surat dokter memudahkan HR menyetujui.' : '', html`<div class="stack">
          ${textarea({ name: 'reason', label: sick ? 'Keluhan' : 'Alasan', required: true, placeholder: sick ? 'Contoh: demam sejak semalam' : 'Contoh: mengurus dokumen di kantor kelurahan' })}
          <div class="field"><span class="label">Lampiran ${!type.attachment_required && html`<span class="opt">(opsional)</span>`}</span>
            <label class="upload">${icon('paperclip')}<span><b data-file>Pilih Foto Atau PDF</b><small class="muted">Foto besar diperkecil otomatis. PDF maksimal 5 MB.</small></span><input type="file" name="file" accept="${ACCEPT}" data-change="berkas"></label><p class="error"></p></div>
          ${isAdmin() && checkbox({ name: 'approve', label: 'Langsung Setujui', note: 'Berlaku untuk pengajuan yang Anda isikan bagi karyawan lain.' })}
        </div>`)}
        <div class="form-foot"><a class="btn btn-quiet" href="#/pengajuan/baru">Batal</a><button class="btn">Kirim Pengajuan</button></div>
      </form>`;
  },

  ready: (root, data) => data.type && count(root, data),

  actions: {
    hitung(form, ctx, event) {
      const { start, end } = form.elements;
      if (event.target === start && end && end.value < start.value) setValue(end, start.value);
      count(ctx.root, ctx.data);
    },
    berkas(input) {
      $('[data-file]', input.closest('.upload')).textContent = input.files[0]?.name ?? 'Pilih Foto Atau PDF';
    },
    async kirim(form, ctx) {
      const { type } = ctx.data;
      const data = validate(form, { end: (d) => (d.end < d.start ? 'Tidak boleh sebelum tanggal mulai.' : '') });
      if (!data) return;
      if (type.attachment_required && !data.file) {
        setError(form, 'file', 'Lampiran wajib untuk jenis ini.');
        return;
      }
      const employee = data.employee || app.me.id;
      const attachment = data.file ? (await upload(employee, data.file)).path : null;
      const row = await submitLeave({
        p_type: type.code,
        p_start: data.start,
        p_end: data.end ?? data.start,
        p_reason: data.reason,
        p_half_day_off: data.half ?? null,
        p_attachment: attachment,
        p_employee: employee,
        p_approve: data.approve ?? false,
      });
      toast(row.status === 'approved' ? `${type.name} dicatat dan disetujui.` : 'Pengajuan terkirim. Anda akan diberi tahu saat diputuskan.');
      ctx.go(`/pengajuan/leave/${row.id}`);
    },
  },
};

/** Ringkasan jumlah hari dan sisa cuti, langsung berubah saat tanggal diganti */
function count(root, { type, balances }) {
  const form = $('form', root);
  const { start, end = null, employee = app.me.id } = readForm(form);
  const until = end ?? start;
  const target = $('[data-count]', root);
  if (!start || !until || until < start || diffDays(start, until) > 200) {
    paint(target, '');
    return;
  }
  if (type.attendance_status === 'setengah_hari') {
    const half = halfDay(dayOn(start));
    $('[data-half-in]', root).textContent = fromMinutes(half.resume);
    $('[data-half-out]', root).textContent = fromMinutes(half.leave);
  }
  const all = eachDay(start, until);
  const days = all.filter(isWorkday);
  const skipped = all.filter(holidayOn).map((d) => `${dayMonth(d)} ${holidayOn(d).name}`);
  const total = type.count_calendar_days ? all.length : days.length;
  const lines = [];
  let tone = '';
  if (!total) {
    tone = 'bad';
    lines.push('Tanggal yang dipilih bukan hari kerja.');
  } else if (type.attendance_status !== 'setengah_hari') {
    lines.push(html`<b>${total} hari ${type.count_calendar_days ? 'kalender' : 'kerja'}</b>${days.length && days.length <= 6 && !type.count_calendar_days ? `: ${days.map(dayMonth).join('; ')}` : ''}.`);
  }
  if (skipped.length) lines.push(`Tidak dihitung: ${skipped.join('; ')}.`);
  if (type.max_days && total > type.max_days) {
    tone = 'bad';
    lines.push(`${type.name} paling lama ${type.max_days} hari.`);
  }
  if (type.uses_quota) {
    const b = balances.find((x) => x.employee_id === employee);
    if (b) {
      const free = b.remaining - Number(b.pending);
      if (total > free) tone = 'bad';
      lines.push(`Sisa cuti ${b.remaining} hari${+b.pending ? `, ${decimal(b.pending)} hari di antaranya sedang menunggu persetujuan` : ''}.`);
    }
    const months = app.settings.leave_min_service_months;
    const join = employee === app.me.id ? app.me.join_date : null;
    if (join) {
      const eligible = new Date(`${join}T00:00:00Z`);
      eligible.setUTCMonth(eligible.getUTCMonth() + months);
      const date = eligible.toISOString().slice(0, 10);
      if (start < date) {
        tone = 'bad';
        lines.push(`Cuti tahunan baru bisa diambil mulai ${dateShort(date)}, setelah masa kerja ${months} bulan.`);
      }
    }
  }
  paint(target, lines.length ? notice(lines.map((l) => html`<div>${l}</div>`), { tone, name: tone ? 'alert' : 'calendar' }) : '');
}
