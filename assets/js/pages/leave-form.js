// Satu form untuk semua jenis tidak masuk kerja: cuti, pinjam cuti, izin, sakit, setengah hari, dinas, dan cuti khusus

import { $, html, paint } from '../core/dom.js';
import { today } from '../core/clock.js';
import { addDays, diffDays, eachDay } from '../core/date.js';
import { dateShort, dayMonth, decimal } from '../core/format.js';
import { app, dayOn, holidayOn, isAdmin, isWorkday, leaveStart, loadDays } from '../core/store.js';
import { fromMinutes, halfDay } from '../domain/workday.js';
import { leaveBalances, listEmployees } from '../services/employees.js';
import { ACCEPT, upload } from '../services/files.js';
import { myRequests, submitLeave } from '../services/requests.js';
import { showApprovers } from '../ui/approvers.js';
import { calendar } from '../ui/calendar.js';
import { checkbox, field, readForm, section, select, setError, textarea, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { balanceView, isEntitled, leaveLeft } from '../ui/leave-balance.js';
import { board, notice, pageHead, panel, requestPill } from '../ui/parts.js';
import { setValue } from '../ui/pick.js';
import { toast, toastError } from '../ui/toast.js';

/** Hari kerja terdekat, supaya form tidak terbuka dengan tanggal libur */
const nearest = () => eachDay(today(), addDays(today(), 14)).find((d) => isWorkday(d)) ?? today();

export default {
  async load({ params, go }) {
    const type = app.leaveTypes.get(params.type);
    if (!type?.is_active) {
      go('/pengajuan/baru');
      return {};
    }
    const year = +today().slice(0, 4);
    const [employees, balances, mine] = await Promise.all([isAdmin() ? listEmployees() : null, type.uses_quota ? leaveBalances(year) : [], myRequests(),
      isAdmin() && loadDays(addDays(today(), -60), addDays(today(), 400))]);
    return { type, employees, balances: { [year]: balances }, mine: mine.filter((r) => r.kind === 'leave') };
  },

  view({ type, employees }) {
    if (!type) return '';
    const half = type.attendance_status === 'setengah_hari';
    const sick = type.attendance_status === 'sakit';
    const first = nearest();
    return board(html`
      ${pageHead(html`<span data-title>${type.name}</span>`, { back: ['#/pengajuan/baru', 'Jenis Pengajuan'], note: html`<span data-note>${type.description}</span>` })}
      <form data-do="kirim" data-change="hitung" novalidate>
        ${employees && section('Karyawan', 'HR bisa mengisi untuk karyawan lain.', select({ name: 'employee', label: 'Diajukan Untuk', value: app.me.id, options: employees.map((e) => [e.id, `${e.full_name} (${e.employee_no})${e.id === app.me.id ? ' - Saya' : ''}`]) }))}
        ${section('Waktu', half ? 'Pilih tanggal dan bagian hari yang tidak masuk.' : 'Akhir pekan dan hari libur tidak dihitung.', html`
          <div class="grid">
            ${field({ name: 'start', type: 'date', label: half ? 'Tanggal' : 'Mulai Tanggal', required: true, value: first, span: 6 })}
            ${!half && field({ name: 'end', type: 'date', label: 'Sampai Tanggal', required: true, value: first, span: 6 })}
            ${half && html`<div class="field c-6"><span class="label">Tidak Masuk</span><div class="chips">
              <label class="chip"><input type="radio" name="half" value="pagi" checked>Pagi, Masuk&nbsp;<span data-half-in></span></label>
              <label class="chip"><input type="radio" name="half" value="siang">Siang, Pulang&nbsp;<span data-half-out></span></label></div></div>`}
          </div>
          <div data-count style="margin-top:1.6rem"></div>`)}
        ${section('Keterangan', sick ? 'Surat dokter memudahkan HR menyetujui.' : '', html`<div class="stack">
          ${textarea({ name: 'reason', label: sick ? 'Keluhan' : 'Alasan', required: true, placeholder: sick ? 'Contoh: demam sejak semalam' : 'Contoh: mengurus dokumen di kantor kelurahan' })}
          <div class="field"><span class="label">Lampiran ${!type.attachment_required && html`<span class="opt">(opsional)</span>`}</span>
            <label class="upload">${icon('paperclip')}<span><b data-file>Pilih Foto Atau PDF</b><small class="muted">Foto besar diperkecil otomatis. PDF maksimal 5 MB.</small></span><input type="file" name="file" accept="${ACCEPT}" data-change="berkas"></label><p class="error"></p></div>
          ${isAdmin() && checkbox({ name: 'approve', label: 'Langsung Setujui', note: 'Berlaku untuk pengajuan yang Anda isikan bagi karyawan lain.' })}
        </div>`)}
        <div class="form-foot"><a class="btn btn-quiet" href="#/pengajuan/baru">Batal</a><button class="btn" data-send>Kirim Pengajuan</button></div>
      </form>`, html`
      <div data-approvers></div>
      ${type.uses_quota && panel(html`<span data-balance-title>Cuti Tahunan</span>`, html`<div data-balance></div>`)}
      ${panel('Kalender', html`<div data-calendar></div>`)}
      ${rules(type)}
      <div data-latest></div>`, 'form');
  },

  ready(root, data) {
    if (data.type) refresh(root, data);
  },

  actions: {
    hitung(form, ctx, event) {
      const { start, end } = form.elements;
      if (event.target === start && end && end.value < start.value) setValue(end, start.value);
      return refresh(ctx.root, ctx.data);
    },
    /** Klik di kalender: klik pertama mengisi tanggal mulai, klik berikutnya sesudahnya mengisi tanggal selesai */
    tanggal(el, ctx) {
      const { start, end } = $('form', ctx.root).elements;
      const { date } = el.dataset;
      const extend = end && start.value === end.value && date > start.value;
      if (extend) setValue(end, date);
      else for (const input of [start, end]) if (input) setValue(input, date);
      return refresh(ctx.root, ctx.data);
    },
    bulan(el, ctx) {
      ctx.data.shown = el.dataset.value;
      drawCalendar(ctx.root, ctx.data);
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
      const name = row.is_advance ? 'Pinjam cuti' : type.name;
      toast(row.status === 'approved' ? `${name} dicatat dan disetujui.` : `${row.is_advance ? 'Pinjam cuti terkirim' : 'Pengajuan terkirim'}. Anda akan diberi tahu saat diputuskan.`);
      ctx.go(`/pengajuan/leave/${row.id}`);
    },
  },
};

function rules(type) {
  const lines = [
    type.count_calendar_days ? 'Dihitung per hari kalender, termasuk akhir pekan dan hari libur.' : 'Akhir pekan dan hari libur di tengahnya tidak dihitung.',
    type.max_days && `Paling lama ${type.max_days} hari sekali pengajuan.`,
    type.uses_quota && 'Memotong saldo cuti tahunan.',
    type.uses_quota && app.settings.leave_advance_max > 0 && `Yang belum ${app.settings.leave_min_service_months} bulan bekerja bisa meminjam cuti, paling banyak ${app.settings.leave_advance_max} hari.`,
    type.deduct_salary && 'Gaji dipotong sesuai jumlah harinya.',
    type.voids_premium && 'Premi kehadiran bulan itu tidak dibayar.',
    type.attachment_required && 'Lampiran wajib diisi.',
    'Selama masih menunggu, pengajuan bisa dibatalkan kapan saja.',
  ];
  return panel('Ketentuan', html`<ul class="tips">${lines.filter(Boolean).map((l) => html`<li>${l}</li>`)}</ul>`);
}

const latest = (rows) => rows.length > 0 && panel('Pengajuan Terakhir', html`<div class="list">${rows.slice(0, 4).map((r) => html`<a class="row" href="${r.link}"><span class="row-main"><b>${r.title}</b><small>${r.when}, ${r.amount}</small></span>${requestPill(r.status)}</a>`)}</div>`, ['#/pengajuan', 'Lihat Semua']);

/** Saldo cuti tahun yang dipilih, diambil sekali per tahun */
async function balancesOf(data, year) {
  data.balances[year] ??= await leaveBalances(year);
  return data.balances[year];
}

/** Karyawan dan tanggal yang sedang dipilih di form */
function chosen(root) {
  const { start, end = null, employee = app.me.id } = readForm($('form', root));
  return { start, until: end ?? start, employee };
}

/** Kalender: tanggal terpilih, dan pengajuan lain yang sudah ada supaya tidak bentrok */
function drawCalendar(root, { shown, mine }) {
  const { start, until, employee } = chosen(root);
  const active = employee === app.me.id ? mine.filter((r) => r.status === 'pending' || r.status === 'approved') : [];
  paint($('[data-calendar]', root), calendar(shown, {
    employee,
    action: 'tanggal',
    move: 'bulan',
    look: (d) => {
      const other = active.find((r) => r.start_date <= d && r.end_date >= d);
      return { picked: d >= start && d <= until, tone: other && 'cuti', note: other && `${other.title}${other.status === 'pending' ? ', menunggu' : ''}` };
    },
  }));
}

/** Semua yang mengikuti tanggal dan karyawan terpilih: jumlah hari, saldo, kalender, dan judul */
async function refresh(root, data) {
  const { type, employees, mine } = data;
  const { start, until, employee } = chosen(root);
  if (!start) return;
  const self = employee === app.me.id;
  const person = self ? app.me : employees.find((e) => e.id === employee);
  const advance = type.uses_quota && start < leaveStart(person.join_date);

  data.shown = start.slice(0, 7);
  drawCalendar(root, data);
  paint($('[data-latest]', root), self ? latest(mine) : '');
  const borrowing = advance && app.settings.leave_advance_max > 0;
  $('[data-title]', root).textContent = borrowing ? 'Pinjam Cuti' : type.name;
  $('[data-note]', root).textContent = borrowing ? 'Cuti yang diambil sebelum hak cuti tahunan mulai.' : type.description;
  $('[data-send]', root).textContent = borrowing ? 'Ajukan Pinjam Cuti' : 'Kirim Pengajuan';
  showApprovers(root, employee, advance ? 'pinjam_cuti' : type.code);

  let balance = null;
  if (type.uses_quota) {
    const year = +start.slice(0, 4);
    const rows = await balancesOf(data, year).catch(toastError);
    balance = rows?.find((b) => b.employee_id === employee);
    // Tanggalnya sudah diganti lagi selagi menunggu jawaban server
    if (!root.isConnected || $('form', root).elements.start.value !== start) return;
    paint($('[data-balance]', root), balance ? balanceView(balance, { self }) : '');
    $('[data-balance-title]', root).textContent = `Cuti Tahunan${self ? '' : ` ${person.full_name.split(' ')[0]}`} ${year}`;
  }
  paint($('[data-count]', root), until >= start && diffDays(start, until) <= 200 ? count(type, start, until, balance, self, employee) : '');
  if (type.attendance_status === 'setengah_hari') {
    const half = halfDay(dayOn(start));
    $('[data-half-in]', root).textContent = fromMinutes(half.resume);
    $('[data-half-out]', root).textContent = fromMinutes(half.leave);
  }
}

/** Ringkasan jumlah hari, dan apakah saldo atau batas pinjamnya cukup */
function count(type, start, until, balance, self, employee) {
  const all = eachDay(start, until);
  const days = all.filter((d) => isWorkday(d, employee));
  const total = type.attendance_status === 'setengah_hari' ? (days.length ? 0.5 : 0) : type.count_calendar_days ? all.length : days.length;
  if (!total) return notice('Tanggal yang dipilih bukan hari kerja.', { tone: 'bad', name: 'alert' });

  const lines = [];
  let tone = '';
  let name = 'calendar';
  if (total >= 1) lines.push(html`<b>${total} hari ${type.count_calendar_days ? 'kalender' : 'kerja'}</b>${days.length <= 6 && !type.count_calendar_days ? `: ${days.map(dayMonth).join('; ')}` : ''}.`);
  const skipped = all.filter((d) => holidayOn(d, employee));
  if (skipped.length && !type.count_calendar_days) lines.push(`Tidak dihitung: ${skipped.map((d) => `${dayMonth(d)} ${holidayOn(d, employee).name}`).join('; ')}.`);
  if (type.max_days && total > type.max_days) {
    tone = 'bad';
    lines.push(`${type.name} paling lama ${type.max_days} hari.`);
  }
  if (balance) {
    const left = leaveLeft(balance, start);
    const who = self ? 'Anda' : 'karyawan ini';
    if (isEntitled(balance, start)) {
      if (total > left) tone = 'bad';
      lines.push(`Sisa cuti ${who} ${decimal(balance.remaining)} hari${balance.pending > 0 ? `, ${decimal(balance.pending)} hari di antaranya sedang menunggu persetujuan` : ''}.`);
    } else if (!app.settings.leave_advance_max) {
      tone = 'bad';
      lines.push(`Cuti tahunan baru bisa diambil mulai ${dateShort(balance.eligible_from)}, setelah masa kerja ${app.settings.leave_min_service_months} bulan.`);
    } else {
      if (total > left) tone = 'bad';
      name = 'borrow';
      lines.push(html`<b>Pinjam Cuti.</b> Hak cuti ${who} mulai ${dateShort(balance.eligible_from)}, jadi harinya dipotong dari jatah tahun ${balance.eligible_from.slice(0, 4)}.`);
      lines.push(`Masih bisa meminjam ${decimal(Math.max(0, left))} dari ${app.settings.leave_advance_max} hari.`);
    }
  }
  return notice(lines.map((l) => html`<div>${l}</div>`), { tone, name: tone === 'bad' ? 'alert' : name });
}
