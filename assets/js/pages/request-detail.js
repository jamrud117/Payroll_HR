import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateLong, dateShort, dateTime, decimal, timeOf } from '../core/format.js';
import { app, isAdmin } from '../core/store.js';
import { attendanceOf } from '../services/attendance.js';
import { leaveBalances } from '../services/employees.js';
import { openFile } from '../services/files.js';
import { awayBetween, cancelRequest, canDecide, decide, getRequest, myRequests } from '../services/requests.js';
import { askDialog, confirmDialog } from '../ui/dialog.js';
import { icon } from '../ui/icon.js';
import { balanceView, isEntitled } from '../ui/leave-balance.js';
import { board, empty, notice, pageHead, pairs, panel, person, pill, requestPill } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const canCancel = (r) => {
  if (r.period_id) return false;
  if (r.status === 'pending') return r.employee_id === app.me.id || isAdmin();
  if (r.status !== 'approved' || r.kind === 'correction') return false;
  return isAdmin() || (r.employee_id === app.me.id && r.sortDate > today());
};

export default {
  tables: ['leave_requests', 'overtime_requests', 'attendance_corrections'],

  async load({ params }) {
    const row = await getRequest(params.kind, params.id);
    if (!row) return {};
    const mine = row.employee_id === app.me.id;
    const deciding = row.status === 'pending' && canDecide(row);
    const [records, balances, away, others] = await Promise.all([
      deciding && row.kind !== 'leave' ? attendanceOf(row.employee_id, row.work_date, row.work_date) : [],
      row.kind === 'leave' && app.leaveTypes.get(row.leave_type)?.uses_quota ? leaveBalances(+row.start_date.slice(0, 4), row.employee_id) : [],
      deciding && row.kind === 'leave' ? awayBetween(row.start_date, row.end_date) : [],
      mine ? myRequests() : [],
    ]);
    return { row, deciding, record: records[0], balance: balances[0], away: away.filter((a) => a.employee_id !== row.employee_id), others: others.filter((o) => o.id !== row.id) };
  },

  view({ row: r, deciding, record, balance, away, others }) {
    if (!r) return empty('Pengajuan Tidak Ditemukan', 'Mungkin sudah dihapus, atau Anda tidak punya akses untuk melihatnya.', { name: 'request', action: html`<a class="btn btn-quiet" href="#/pengajuan">Ke Pengajuan Saya</a>` });
    const mine = r.employee_id === app.me.id;
    const back = mine ? ['#/pengajuan', 'Pengajuan'] : ['#/persetujuan', 'Persetujuan'];
    const first = r.employee.full_name.split(' ')[0];
    return board(html`
      ${pageHead(r.title, { back })}
      <div class="row" style="padding-top:0;margin-bottom:2.2rem"><span class="row-main">${person(r.employee, { note: [r.employee.employee_no, r.department].filter(Boolean).join(', ') })}</span>${requestPill(r.status)}</div>
      ${pairs([...detail(r), ['Diajukan', dateTime(r.created_at)]])}
      <section class="section"><h2>${r.kind === 'overtime' ? 'Pekerjaan' : 'Alasan'}</h2><p style="margin-top:.6rem;white-space:pre-line">${r.reason}</p>
        ${r.attachment_path && html`<p style="margin-top:1.4rem"><button class="btn btn-quiet btn-sm" data-do="lampiran">${icon('paperclip')}Buka Lampiran</button></p>`}</section>
      ${r.is_advance && balance && html`<div style="margin-top:2.2rem">${notice(`Hak cuti ${mine ? 'Anda' : first} mulai ${dateShort(balance.eligible_from)}. Hari yang dipinjam dipotong dari jatah tahun ${balance.eligible_from.slice(0, 4)}${r.status === 'pending' && !isAdmin() ? ', dan HR yang memutuskan pengajuan ini' : ''}.`, { name: 'borrow' })}</div>`}
      ${deciding && r.kind !== 'leave' && html`<div style="margin-top:2.2rem">${notice(record?.clock_in ? `Absen tercatat hari itu: masuk ${timeOf(record.clock_in)}, pulang ${record.clock_out ? timeOf(record.clock_out) : 'belum ada'}.` : 'Belum ada jam absen pada tanggal itu.', { name: 'clock' })}</div>`}
      ${r.decided_at && html`<section class="section"><h2>${r.status === 'rejected' ? 'Ditolak' : 'Disetujui'}</h2><p class="muted" style="margin-top:.6rem">${r.decider?.full_name ?? 'HR'}, ${dateTime(r.decided_at)}</p>${r.decision_note && html`<p style="margin-top:.6rem">${r.decision_note}</p>`}</section>`}
      ${r.period_id && html`<div style="margin-top:2.2rem">${notice('Lembur ini sudah masuk slip gaji yang ditutup.', { name: 'lock' })}</div>`}
      <div class="form-foot">
        ${canCancel(r) && html`<button class="btn btn-danger" data-do="batalkan">Batalkan Pengajuan</button>`}
        ${deciding && html`<span class="grow"></span><button class="btn btn-quiet" data-do="tolak">Tolak</button><button class="btn" data-do="setujui">Setujui</button>`}
      </div>`, html`
      ${balance && panel(`Cuti Tahunan${mine ? '' : ` ${first}`} ${r.start_date.slice(0, 4)}`, html`${balanceView(balance, { self: mine })}${deciding && isEntitled(balance) && html`<p class="hint">Pengajuan ini terhitung di bagian yang menunggu.</p>`}`)}
      ${deciding && r.kind === 'leave' && panel('Tidak Masuk Di Tanggal Yang Sama', away.length
        ? html`<div class="list">${away.slice(0, 8).map((a) => html`<a class="row" href="${a.link}"><span class="row-main"><b>${a.employee.full_name}</b><small>${[a.department, a.when].filter(Boolean).join(', ')}</small></span>${pill(a.title, a.tone)}</a>`)}</div>`
        : html`<p>Belum ada karyawan lain yang izin atau cuti pada tanggal ini.</p>`)}
      ${others.length > 0 && panel('Pengajuan Lain', html`<div class="list">${others.slice(0, 5).map((o) => html`<a class="row" href="${o.link}"><span class="row-main"><b>${o.title}</b><small>${o.when}, ${o.amount}</small></span>${requestPill(o.status)}</a>`)}</div>`, ['#/pengajuan', 'Lihat Semua'])}
      ${panel('Setelah Disetujui', html`<p>${AFTER[r.kind]}</p>`)}`, 'form');
  },

  actions: {
    lampiran: (el, ctx) => openFile(ctx.data.row.attachment_path),
    async batalkan(el, { data: { row }, reload }) {
      const sure = await confirmDialog({ title: 'Batalkan Pengajuan?', body: row.status === 'approved' ? 'Catatan absensi untuk tanggal ini ikut dicabut.' : 'Pengajuan tidak akan diproses.', yes: 'Batalkan Pengajuan', no: 'Kembali', danger: true });
      if (!sure) return;
      await cancelRequest(row.kind, row.id);
      toast('Pengajuan dibatalkan.');
      await reload();
    },
    async setujui(el, { data: { row }, go }) {
      await decide(row.kind, row.id, true);
      toast('Pengajuan disetujui.');
      go('/persetujuan');
    },
    async tolak(el, { data: { row }, go }) {
      const note = await askDialog({ title: 'Tolak Pengajuan?', label: 'Alasan Penolakan', yes: 'Tolak', danger: true });
      if (note == null) return;
      await decide(row.kind, row.id, false, note);
      toast('Pengajuan ditolak.');
      go('/persetujuan');
    },
  },
};

const AFTER = {
  leave: 'Tanggalnya langsung tercatat di absensi. Sebelum tanggalnya tiba, pengajuan masih bisa dibatalkan sendiri. Sesudah itu lewat HR.',
  overtime: 'Jamnya dibayar di gaji periode yang sedang berjalan, lalu terkunci begitu slipnya terbit.',
  correction: 'Jam di absensi langsung berubah, dan telat atau pulang cepatnya dihitung ulang.',
};

function detail(r) {
  if (r.kind === 'leave') {
    return [
      ['Tanggal', r.start_date === r.end_date ? dateLong(r.start_date) : r.when],
      [r.half_day_off ? 'Bagian Hari' : 'Lama', r.half_day_off ? `Tidak masuk ${r.half_day_off}` : `${decimal(r.days)} hari`],
    ];
  }
  if (r.kind === 'overtime') {
    return [
      ['Tanggal', dateLong(r.work_date)],
      ['Jam', `${r.start_time.slice(0, 5).replace(':', '.')} - ${r.end_time.slice(0, 5).replace(':', '.')}${r.break_minutes ? `, istirahat ${r.break_minutes} menit` : ''}`],
      ['Dihitung', `${decimal(r.hours)} jam, ${r.day_type === 'holiday' ? 'hari libur' : 'hari kerja'}`],
    ];
  }
  return [['Tanggal', dateLong(r.work_date)], ['Jam Yang Diajukan', r.amount]];
}
