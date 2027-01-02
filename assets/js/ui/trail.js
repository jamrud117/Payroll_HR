// Identitas: siapa membuat, mengubah, menyetujui, dan membatalkan, lengkap dengan tanggal dan jamnya

import { html } from '../core/dom.js';
import { dateTime } from '../core/format.js';
import { people, signed } from '../domain/identity.js';
import { LEVELS } from '../domain/units.js';
import { icon } from './icon.js';
import { avatar } from './parts.js';

/** Siapa yang membuat dan terakhir mengubah sebuah data. Kosong bila tidak tercatat. */
export const stamps = (row, { made = 'Dibuat', changed = 'Diubah' } = {}) => (row?.made_by || row?.changed_by) && html`<p class="stamps">
  ${row.made_by && html`<span>${made} ${signed(row.made_by)}</span>`}${row.changed_by && html`<span>${changed} ${signed(row.changed_by)}</span>`}</p>`;

const SOURCE = { pengajuan: 'Disetujui', koreksi: 'Koreksi disetujui' };
/** Siapa yang mencatat atau mengubah absensi ini, bila bukan karyawannya sendiri */
export function recorder(r) {
  const by = [r?.changed_by, r?.made_by].find((x) => x && x.id !== r.employee_id);
  if (by) return html`<small class="recorder">${SOURCE[r.source] ?? (by === r.changed_by ? 'Diubah' : 'Dicatat')} ${signed(by)}</small>`;
  return r?.source === 'sistem' && html`<small class="recorder">Ditandai otomatis oleh sistem</small>`;
}

const WHO = { manager: 'atasan langsung', hr: 'HR', super: 'Super Admin' };
const entryName = (entry) => (entry.level ? `atasan ${LEVELS[entry.level].toLowerCase()}` : WHO[entry.type] ?? `${entry.name} (${entry.title})`);

const item = (tone, mark, title, content) => html`<li class="${tone}"><span class="trail-mark">${mark}</span><div><b>${title}</b>${content}</div></li>`;
const person = (by, verb) => html`<p>${verb} <strong>${by.name}</strong>, ${by.title}${by.for && ` mewakili ${by.for}`}</p><small>${dateTime(by.at)}</small>${by.note && html`<blockquote>${by.note}</blockquote>`}`;

function step(s, waiting) {
  const decided = s.decisions.at(-1);
  const verdicts = s.decisions.map((d) => person(d, d.approve ? 'Disetujui' : 'Ditolak'));
  if (s.status === 'approved') return item('is-done', avatar(decided.name), s.name, verdicts);
  if (s.status === 'rejected') return item('is-bad', avatar(decided.name), s.name, verdicts);
  if (s.status === 'skipped') return item('is-off', icon('minus', 'icon-sm'), s.name, html`<small>Dilewati, belum ada orangnya</small>`);
  if (s.status === 'waiting') return item('is-off', '', s.name, html`<small>Setelah tahap di atas: ${s.approvers.map(entryName).join(s.mode === 'all' ? ' dan ' : ' atau ')}</small>`);
  return item('is-now', icon('wait', 'icon-sm'), s.name, html`${verdicts}${waiting && html`<p>${s.mode === 'all' ? 'Menunggu semuanya' : 'Menunggu'}: ${waiting.length ? people(waiting, s.mode) : 'belum ada orangnya, Super Admin bisa mewakili'}</p>`}`);
}

/** Perjalanan satu pengajuan dari diajukan sampai diputuskan. Setelah ditolak atau dibatalkan, tahap yang belum tercapai tidak ditulis. */
export function trailView({ flow, waiting = [], status }, { by, at, verb = 'Diajukan' }) {
  const stopped = status === 'cancelled' || status === 'rejected';
  return html`<ol class="trail">
  ${by && item('is-done', avatar(by.name), verb, html`<p><strong>${by.name}</strong>, ${by.title}</p><small>${dateTime(at ?? by.at)}</small>`)}
  ${(flow.steps ?? []).filter((s) => !stopped || s.decisions.length || s.status === 'skipped').map((s) => step(s, stopped ? null : waiting))}
  ${flow.cancelled && item('is-bad', avatar(flow.cancelled.name), 'Dibatalkan', person(flow.cancelled, 'Oleh'))}</ol>`;
}
