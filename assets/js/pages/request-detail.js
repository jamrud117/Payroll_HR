import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateLong, dateTime, decimal, timeOf } from '../core/format.js';
import { app, isAdmin } from '../core/store.js';
import { attendanceOf } from '../services/attendance.js';
import { leaveBalances } from '../services/employees.js';
import { openFile } from '../services/files.js';
import { cancelRequest, canDecide, decide, getRequest } from '../services/requests.js';
import { askDialog, confirmDialog } from '../ui/dialog.js';
import { icon } from '../ui/icon.js';
import { empty, notice, pageHead, pairs, person, requestPill } from '../ui/parts.js';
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
    const deciding = row.status === 'pending' && canDecide(row);
    const [records, balances] = await Promise.all([
      deciding && row.kind !== 'leave' ? attendanceOf(row.employee_id, row.work_date, row.work_date) : [],
      deciding && row.kind === 'leave' && app.leaveTypes.get(row.leave_type)?.uses_quota ? leaveBalances(+row.start_date.slice(0, 4), row.employee_id) : [],
    ]);
    return { row, deciding, record: records[0], balance: balances[0] };
  },

  view({ row: r, deciding, record, balance }) {
    if (!r) return empty('Pengajuan Tidak Ditemukan', 'Mungkin sudah dihapus, atau Anda tidak punya akses untuk melihatnya.', { name: 'request', action: html`<a class="btn btn-quiet" href="#/pengajuan">Ke Pengajuan Saya</a>` });
    const mine = r.employee_id === app.me.id;
    const back = mine ? ['#/pengajuan', 'Pengajuan'] : ['#/persetujuan', 'Persetujuan'];
    return html`
      ${pageHead(r.title, { back })}
      <div class="form-narrow">
        <div class="row" style="padding-top:0;margin-bottom:22px"><span class="row-main">${person(r.employee, { note: [r.employee.employee_no, r.department].filter(Boolean).join(', ') })}</span>${requestPill(r.status)}</div>
        ${pairs([
          ...detail(r),
          ['Diajukan', dateTime(r.created_at)],
        ])}
        <section class="section"><h2>${r.kind === 'overtime' ? 'Pekerjaan' : 'Alasan'}</h2><p style="margin-top:6px;white-space:pre-line">${r.reason}</p>
          ${r.attachment_path && html`<p style="margin-top:14px"><button class="btn btn-quiet btn-sm" data-do="lampiran">${icon('paperclip')}Buka Lampiran</button></p>`}</section>
        ${deciding && (record || balance || r.kind !== 'leave') && html`<div style="margin-top:22px">${notice(
          balance ? `Sisa cuti ${r.employee.full_name} ${balance.remaining} hari, belum dikurangi pengajuan ini.`
            : record?.clock_in ? `Absen tercatat hari itu: masuk ${timeOf(record.clock_in)}, pulang ${record.clock_out ? timeOf(record.clock_out) : 'belum ada'}.`
              : 'Belum ada jam absen pada tanggal itu.', { name: 'clock' })}</div>`}
        ${r.decided_at && html`<section class="section"><h2>${r.status === 'rejected' ? 'Ditolak' : 'Disetujui'}</h2><p class="muted" style="margin-top:6px">${r.decider?.full_name ?? 'HR'}, ${dateTime(r.decided_at)}</p>${r.decision_note && html`<p style="margin-top:6px">${r.decision_note}</p>`}</section>`}
        ${r.period_id && html`<div style="margin-top:22px">${notice('Lembur ini sudah masuk slip gaji yang ditutup.', { name: 'lock' })}</div>`}
        <div class="form-foot">
          ${canCancel(r) && html`<button class="btn btn-danger" data-do="batalkan">Batalkan Pengajuan</button>`}
          ${deciding && html`<span class="grow"></span><button class="btn btn-quiet" data-do="tolak">Tolak</button><button class="btn" data-do="setujui">Setujui</button>`}
        </div>
      </div>`;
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
