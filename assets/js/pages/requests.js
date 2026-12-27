import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateShort } from '../core/format.js';
import { app } from '../core/store.js';
import { leaveBalances } from '../services/employees.js';
import { myRequests } from '../services/requests.js';
import { icon } from '../ui/icon.js';
import { empty, pageHead, requestPill, stat } from '../ui/parts.js';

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
    return html`
      ${pageHead('Pengajuan', { note: 'Cuti, izin, sakit, lembur, dan koreksi absen Anda.', actions: html`<a class="btn" href="#/pengajuan/baru">${icon('plus')}Buat Pengajuan</a>` })}
      <dl class="stats" style="margin-bottom:24px">
        ${stat('Sisa Cuti Tahunan', balance.remaining, { unit: `dari ${balance.quota + balance.adjustment} hari` })}
        ${stat('Sudah Dipakai', balance.used, { unit: 'hari' })}
        ${+balance.pending > 0 && stat('Menunggu Persetujuan', +balance.pending, { unit: 'hari' })}
      </dl>
      <div class="tabs" role="group" aria-label="Saring Status">${TABS.map(([key, label]) => html`<button type="button" data-do="saring" data-value="${key}" aria-pressed="${key === tab}">${label}${key === 'pending' && html` <span class="muted">${rows.filter((r) => r.status === 'pending').length || ''}</span>`}</button>`)}</div>
      ${list.length ? html`<div class="list" style="border-top:0">${list.map((r) => html`<a class="row" href="${r.link}">
          <span class="row-icon">${icon(r.icon)}</span>
          <span class="row-main"><b>${r.title}</b><small>${r.when}, ${r.amount}</small></span>
          <span class="muted nowrap desktop-only">Diajukan ${dateShort(r.created_at.slice(0, 10))}</span>
          ${requestPill(r.status)}${icon('right')}</a>`)}</div>`
        : empty(tab ? 'Tidak Ada Di Sini' : 'Belum Ada Pengajuan', tab ? 'Tidak ada pengajuan dengan status ini.' : 'Ajukan cuti, izin, sakit, atau lembur. Statusnya bisa dipantau di halaman ini.', { name: 'request' })}`;
  },

  actions: {
    saring(el, ctx) {
      ctx.query.status = el.dataset.value;
      ctx.draw();
    },
  },
};
