import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateShort, dateTime } from '../core/format.js';
import { app } from '../core/store.js';
import { lastDecision, signer } from '../domain/identity.js';
import { leaveBalances } from '../services/employees.js';
import { myRequests } from '../services/requests.js';
import { agendaPanel } from '../ui/agenda.js';
import { icon } from '../ui/icon.js';
import { balanceView } from '../ui/leave-balance.js';
import { board, empty, pageHead, panel, requestPill } from '../ui/parts.js';
import { commonTypes } from './request-types.js';

const TABS = [['', 'Semua'], ['pending', 'Menunggu'], ['approved', 'Disetujui'], ['selesai', 'Ditolak Dan Batal']];
const inTab = (row, tab) => !tab || row.status === tab || (tab === 'selesai' && ['rejected', 'cancelled'].includes(row.status));

export default {
  tables: ['leave_requests', 'overtime_requests', 'attendance_corrections'],

  async load() {
    const [rows, [balance]] = await Promise.all([myRequests(), leaveBalances(+today().slice(0, 4), app.me.id)]);
    return { rows, balance };
  },

  view({ rows, balance }, { query }) {
    const tab = query.status ?? '';
    const list = rows.filter((r) => inTab(r, tab));
    const waiting = rows.filter((r) => r.status === 'pending').length;
    return board(html`
      ${pageHead('Pengajuan', { note: 'Cuti, izin, sakit, lembur, dan koreksi absen Anda.', actions: html`<a class="btn" href="#/pengajuan/baru">${icon('plus')}Buat Pengajuan</a>` })}
      <div class="tabs" role="group" aria-label="Saring Status">${TABS.map(([key, label]) => html`<button type="button" data-do="saring" data-value="${key}" aria-pressed="${key === tab}">${label}${key === 'pending' && waiting > 0 && html`<span class="count">${waiting}</span>`}</button>`)}</div>
      ${list.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Pengajuan</th><th>Tanggal</th><th>Lama</th><th>Diajukan</th><th>Diputuskan</th><th>Status</th></tr></thead>
        <tbody>${list.map((r) => html`<tr data-href="${r.link}"><td><span class="person"><span class="row-icon">${icon(r.icon)}</span><a href="${r.link}" class="strong" style="text-decoration:none">${r.title}</a></span></td>
          <td class="nowrap wide">${r.when}<span class="phone-only">, ${r.amount}</span></td><td class="desktop-only">${r.amount}</td><td class="nowrap desktop-only">${dateShort(r.created_at.slice(0, 10))}</td>
          <td class="wide">${r.decided_at ? html`${signer(lastDecision(r.flow))}<small>${dateTime(r.decided_at)}</small>` : r.waiting.length ? html`<span class="muted">Menunggu ${r.waiting.map((w) => w.name).join(', ')}</span>` : html`<span class="muted desktop-only">-</span>`}</td><td class="up">${requestPill(r.status)}</td></tr>`)}</tbody></table></div>`
        : tab ? empty('Tidak Ada Di Sini', 'Tidak ada pengajuan dengan status ini.', { name: 'request' })
        : html`<section class="section"><div class="section-head"><div><h2>Belum Ada Pengajuan</h2><p>Setelah dikirim, statusnya bisa dipantau di halaman ini. Mulai dari salah satu ini.</p></div></div>${commonTypes()}</section>`}`, html`
      ${panel('Cuti Tahunan', balanceView(balance))}
      ${agendaPanel(5)}`);
  },

  actions: {
    saring(el, ctx) {
      ctx.query.status = el.dataset.value;
      ctx.draw();
    },
  },
};
