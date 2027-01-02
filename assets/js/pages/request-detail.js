import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateLong, dateShort, decimal, timeOf } from '../core/format.js';
import { app, isAdmin } from '../core/store.js';
import { awaited } from '../domain/identity.js';
import { openFile } from '../services/files.js';
import { awayBetween, cancelRequest, decide, myRequests, openRequest } from '../services/requests.js';
import { rulesFor } from '../services/rules.js';
import { askDialog, confirmDialog } from '../ui/dialog.js';
import { printRequest } from '../ui/documents.js';
import { icon } from '../ui/icon.js';
import { balanceView, isEntitled } from '../ui/leave-balance.js';
import { board, empty, notice, pageHead, pairs, panel, person, pill, requestPill } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { trailView } from '../ui/trail.js';

const canCancel = (r) => {
  if (r.period_id) return false;
  if (r.status === 'pending') return r.employee_id === app.me.id || isAdmin();
  if (r.status !== 'approved' || r.kind === 'correction') return false;
  return isAdmin() || (r.employee_id === app.me.id && r.sortDate > today());
};

export default {
  tables: ['leave_requests', 'overtime_requests', 'attendance_corrections', 'notifications'],

  async load({ params }) {
    const row = await openRequest(params.kind, params.id);
    if (!row) return {};
    const deciding = row.can_decide || row.can_override;
    const [away, others, rules] = await Promise.all([
      deciding && row.kind === 'leave' ? awayBetween(row.start_date, row.end_date) : [],
      row.employee_id === app.me.id ? myRequests() : [],
      row.kind === 'overtime' ? rulesFor(row.work_date) : null,
    ]);
    return { row, deciding, away: away.filter((a) => a.employee_id !== row.employee_id), others: others.filter((o) => o.id !== row.id), limit: rules && overLimit(row, rules.overtime) };
  },

  view({ row: r, deciding, away, others, limit }) {
    if (!r) return empty('Pengajuan Tidak Ditemukan', 'Mungkin sudah dihapus, atau Anda tidak punya akses untuk melihatnya.', { page: true, name: 'request', action: html`<a class="btn btn-quiet" href="#/pengajuan">Ke Pengajuan Saya</a>` });
    const mine = r.employee_id === app.me.id;
    const back = mine ? ['#/pengajuan', 'Pengajuan'] : ['#/persetujuan', 'Persetujuan'];
    const first = r.employee.full_name.split(' ')[0];
    const { balance, record } = r;
    return board(html`
      ${pageHead(r.title, { back, actions: ['approved', 'rejected'].includes(r.status) && html`<button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak</button>` })}
      <div class="row" style="padding-top:0;margin-bottom:2.2rem"><span class="row-main">${person(r.employee, { note: [r.employee.employee_no, r.department].filter(Boolean).join(', ') })}</span>${requestPill(r.status)}</div>
      ${pairs(detail(r))}
      <section class="section"><h2>${r.kind === 'overtime' ? 'Pekerjaan' : 'Alasan'}</h2><p class="free-text" style="margin-top:.6rem">${r.reason}</p>
        ${r.attachment_path && html`<p style="margin-top:1.4rem"><button class="btn btn-quiet btn-sm" data-do="lampiran">${icon('paperclip')}Buka Lampiran</button></p>`}</section>
      ${r.is_advance && balance && html`<div style="margin-top:2.2rem">${notice(`Hak cuti ${mine ? 'Anda' : first} mulai ${dateShort(balance.eligible_from)}. Hari yang dipinjam dipotong dari jatah tahun ${balance.eligible_from.slice(0, 4)}.`, { name: 'borrow' })}</div>`}
      ${deciding && r.kind !== 'leave' && html`<div style="margin-top:2.2rem">${notice(record?.clock_in ? `Absen tercatat hari itu: masuk ${timeOf(record.clock_in)}, pulang ${record.clock_out ? timeOf(record.clock_out) : 'belum ada'}.` : 'Belum ada jam absen pada tanggal itu.', { name: 'clock' })}</div>`}
      ${limit && html`<div style="margin-top:2.2rem">${notice(limit, { tone: 'warn', name: 'warn' })}</div>`}
      <section class="section"><div class="section-head"><div><h2>Persetujuan</h2><p>Mengikuti template ${r.flow.template}.</p></div></div>
        ${trailView(r, { by: r.made_by, at: r.created_at })}</section>
      ${r.period_id && html`<div style="margin-top:2.2rem">${notice('Lembur ini sudah masuk slip gaji yang ditutup.', { name: 'lock' })}</div>`}
      <div class="form-foot">
        ${canCancel(r) && html`<button class="btn btn-danger" data-do="batalkan">Batalkan Pengajuan</button>`}
        ${deciding && html`<span class="grow"></span><button class="btn btn-quiet" data-do="tolak">Tolak</button><button class="btn" data-do="setujui">${r.can_override ? 'Setujui Mewakili' : 'Setujui'}</button>`}
      </div>
      ${r.can_override && html`<p class="hint">Pengajuan ini menunggu ${r.waiting.length ? awaited(r) : 'tahap yang belum ada orangnya'}. Sebagai Super Admin Anda bisa memutuskan mewakilinya, dan itu tertulis di jejak persetujuan.</p>`}`, html`
      ${balance && panel(`Cuti Tahunan${mine ? '' : ` ${first}`} ${r.start_date.slice(0, 4)}`, html`${balanceView(balance, { self: mine })}${deciding && isEntitled(balance) && html`<p class="hint">Pengajuan ini terhitung di bagian yang menunggu.</p>`}`)}
      ${deciding && r.kind === 'leave' && panel('Tidak Masuk Di Tanggal Yang Sama', away.length
        ? html`<div class="list">${away.slice(0, 8).map((a) => html`<a class="row" href="${a.link}"><span class="row-main"><b>${a.employee.full_name}</b><small>${[a.department, a.when].filter(Boolean).join(', ')}</small></span>${pill(a.title, a.tone)}</a>`)}</div>`
        : html`<p>Belum ada karyawan lain yang izin atau cuti pada tanggal ini.</p>`)}
      ${others.length > 0 && panel('Pengajuan Lain', html`<div class="list">${others.slice(0, 5).map((o) => html`<a class="row" href="${o.link}"><span class="row-main"><b>${o.title}</b><small>${o.when}, ${o.amount}</small></span>${requestPill(o.status)}</a>`)}</div>`, ['#/pengajuan', 'Lihat Semua'])}
      ${panel('Setelah Disetujui', html`<p>${AFTER[r.kind]}</p>`)}`, 'form');
  },

  actions: {
    lampiran: (el, ctx) => openFile(ctx.data.row.attachment_path),
    cetak: (el, ctx) => printRequest(ctx.data.row, detail(ctx.data.row)),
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

/** Lembur hari kerja paling banyak 4 jam sehari dan 18 jam seminggu, kecuali diatur lain */
function overLimit(r, { max_day: day, max_week: week, limit }) {
  if (limit === 'off' || r.day_type === 'holiday') return '';
  if (day > 0 && r.hours_day > day) return `Lembur hari itu menjadi ${decimal(r.hours_day)} jam, lebih dari batas ${decimal(day)} jam sehari.`;
  return week > 0 && r.hours_week > week ? `Lembur minggu itu menjadi ${decimal(r.hours_week)} jam, lebih dari batas ${decimal(week)} jam seminggu.` : '';
}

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
