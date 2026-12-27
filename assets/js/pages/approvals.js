import { $$, html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { addDays } from '../core/date.js';
import { dateShort, dateTime } from '../core/format.js';
import { app } from '../core/store.js';
import { awayBetween, decide, decidedRequests, pendingForMe } from '../services/requests.js';
import { checkedValues } from '../ui/form.js';
import { askDialog } from '../ui/dialog.js';
import { icon } from '../ui/icon.js';
import { board, empty, pageHead, panel, person, pill, requestPill } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const KINDS = [['', 'Semua Jenis'], ['leave', 'Cuti Dan Izin'], ['overtime', 'Lembur'], ['correction', 'Koreksi Absen']];

export default {
  tables: ['leave_requests', 'overtime_requests', 'attendance_corrections'],

  async load({ query }) {
    const history = query.tab === 'riwayat';
    const [rows, away] = await Promise.all([history ? decidedRequests() : pendingForMe(), awayBetween(today(), addDays(today(), 14))]);
    return { history, rows, away };
  },

  view: ({ history, away }, ctx, parts) => board(html`
    ${pageHead('Persetujuan', { note: history ? 'Seratus keputusan terakhir.' : 'Yang paling lama menunggu ada di atas.' })}
    <div class="tabs"><a href="#/persetujuan" ${!history && html`aria-current="page"`}>Menunggu</a><a href="#/persetujuan?tab=riwayat" ${history && html`aria-current="page"`}>Riwayat</a></div>
    ${parts.list}`, html`
    ${panel('Tidak Masuk 2 Minggu Ke Depan', away.length
      ? html`<div class="list">${away.slice(0, 9).map((a) => html`<a class="row" href="${a.link}"><span class="row-main"><b>${a.employee.full_name}</b><small>${[a.department, a.when].filter(Boolean).join(', ')}</small></span>${pill(a.title, a.tone)}</a>`)}</div>${away.length > 9 && html`<p class="hint" style="margin-top:.9rem">Dan ${away.length - 9} pengajuan lagi.</p>`}`
      : html`<p>Belum ada izin atau cuti yang disetujui untuk dua minggu ke depan.</p>`)}
    ${app.pendingPosts > 0 && panel('Informasi Menunggu', html`<p>${app.pendingPosts} tulisan karyawan menunggu keputusan Anda. <a class="link" href="#/informasi?tab=antrean">Buka Informasi</a></p>`)}`, 'late'),

  parts: {
    list({ rows, history }, { state }) {
      const kind = state.kind ?? '';
      const list = rows.filter((r) => !kind || r.kind === kind);
      const chips = html`<div class="filters"><div class="chips">${KINDS.map(([key, label]) => html`<button type="button" class="chip" data-do="jenis" data-value="${key}" aria-pressed="${key === kind}">${label} <span class="n">${rows.filter((r) => !key || r.kind === key).length}</span></button>`)}</div>
        ${!history && html`<span class="grow"></span><button class="btn btn-sm" data-do="setujuiPilihan" data-bulk hidden>Setujui Yang Dipilih</button>`}</div>`;
      if (!list.length) return html`${rows.length > 0 && chips}${history ? empty('Belum Ada Keputusan', 'Pengajuan yang sudah diputuskan tercatat di sini.', { name: 'history' }) : empty('Semua Sudah Diputuskan', 'Pengajuan baru langsung muncul di sini tanpa perlu memuat ulang.', { name: 'approve' })}`;
      return html`${chips}<div class="table-wrap"><table class="table table-cards">
        <thead><tr>${!history && html`<th style="width:3.4rem"><label class="check"><input type="checkbox" data-change="semua" aria-label="Pilih Semua"></label></th>`}<th>Karyawan</th><th>Pengajuan</th><th>Alasan</th><th>${history ? 'Keputusan' : 'Diajukan'}</th><th><span class="sr-only">Tindakan</span></th></tr></thead>
        <tbody>${list.map((r) => html`<tr data-href="${r.link}">
          ${!history && html`<td class="desktop-only"><label class="check"><input type="checkbox" name="pilih" value="${r.kind}:${r.id}" data-change="pilih" aria-label="Pilih ${r.employee.full_name}"></label></td>`}
          <td class="lead">${person(r.employee, { note: r.department || r.employee.employee_no })}</td>
          <td class="wide"><a href="${r.link}" class="strong" style="text-decoration:none">${r.title}</a><small>${r.when} (${r.amount})</small></td>
          <td class="wide" style="max-width:clamp(24rem, 28vw, 62rem)"><span class="clip">${r.reason}</span>${r.attachment_path && html`<small>${icon('paperclip', 'icon-sm')} Ada lampiran</small>`}</td>
          <td class="nowrap muted up">${history ? html`${requestPill(r.status)}<small>${r.decider?.full_name}, ${dateTime(r.decided_at)}</small>` : dateShort(r.created_at.slice(0, 10))}</td>
          <td class="actions wide">${!history && html`<button class="btn btn-quiet btn-sm" data-do="tolak" data-kind="${r.kind}" data-id="${r.id}">Tolak</button> <button class="btn btn-sm" data-do="setujui" data-kind="${r.kind}" data-id="${r.id}">Setujui</button>`}</td></tr>`)}</tbody></table></div>`;
    },
  },

  actions: {
    jenis(el, ctx) {
      ctx.state.kind = el.dataset.value;
      ctx.part('list');
    },
    semua(el, ctx) {
      $$('input[name="pilih"]', ctx.root).forEach((box) => { box.checked = el.checked; });
      showBulk(ctx);
    },
    pilih: (el, ctx) => showBulk(ctx),
    async setujui({ dataset }, ctx) {
      await decide(dataset.kind, dataset.id, true);
      toast('Pengajuan disetujui.');
      await ctx.reload();
    },
    async tolak({ dataset }, ctx) {
      const note = await askDialog({ title: 'Tolak Pengajuan?', label: 'Alasan Penolakan', body: 'Alasan ini dikirim ke karyawan.', yes: 'Tolak', danger: true });
      if (note == null) return;
      await decide(dataset.kind, dataset.id, false, note);
      toast('Pengajuan ditolak.');
      await ctx.reload();
    },
    async setujuiPilihan(el, ctx) {
      const items = checkedValues(ctx.root, 'pilih').map((v) => v.split(':'));
      const results = await Promise.allSettled(items.map(([kind, id]) => decide(kind, id, true)));
      const failed = results.filter((r) => r.status === 'rejected');
      if (failed.length) toast(`${items.length - failed.length} disetujui, ${failed.length} gagal: ${failed[0].reason.message}`, { error: true });
      else toast(`${items.length} pengajuan disetujui.`);
      await ctx.reload();
    },
  },
};

function showBulk(ctx) {
  const n = checkedValues(ctx.root, 'pilih').length;
  const button = ctx.root.querySelector('[data-bulk]');
  button.hidden = !n;
  button.textContent = `Setujui ${n} Yang Dipilih`;
}
