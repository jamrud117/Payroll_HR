// Dokumen yang bisa dicetak selain slip gaji: bukti pengajuan dan informasi

import { html, withLinks } from '../core/dom.js';
import { dateTime } from '../core/format.js';
import { lastDecision, signed } from '../domain/identity.js';
import { POST_CATEGORY, REQUEST_STATUS, unitOf } from '../domain/status.js';
import { knownUrl, prepareUrls } from '../services/files.js';
import { pairs } from './parts.js';
import { letterhead, printDocument } from './print.js';
import { unitPath } from './unit.js';

const line = (step, by, verdict, at, note = '') => html`<tr><td>${step}</td><td><b>${by.name}</b><br>${by.title}</td><td>${verdict}${note && html`<br><small>${note}</small>`}</td><td>${dateTime(at ?? by.at)}</td></tr>`;

/** Siapa mengajukan, siapa memutuskan di setiap tahap, dan kapan */
const signatures = ({ flow, made_by: by, created_at: at }) => html`<table class="doc-table"><thead><tr><th>Tahap</th><th>Nama</th><th>Keputusan</th><th>Waktu</th></tr></thead><tbody>
  ${by && line('Pengajuan', by, 'Diajukan', at)}
  ${flow.steps.map((s) => s.decisions.map((d) => line(s.name, d, `${d.approve ? 'Disetujui' : 'Ditolak'}${d.for ? ` mewakili ${d.for}` : ''}`, d.at, d.note)))}
  ${flow.cancelled && line('Pembatalan', flow.cancelled, 'Dibatalkan')}</tbody></table>`;

/** Bukti satu pengajuan. details = pasangan [judul, isi] yang sama dengan di layar. */
export const printRequest = (r, details) => printDocument(html`<div class="doc">
  ${letterhead(html`<h2>${r.title}</h2><p>${REQUEST_STATUS[r.status].label}</p>`)}
  ${pairs([['Nama', r.employee.full_name], ['ID Karyawan', r.employee.employee_no], ['Unit', unitPath(r.employee.unit_id)], ...details])}
  <h3>${r.kind === 'overtime' ? 'Pekerjaan' : 'Alasan'}</h3><p class="free-text">${r.reason}</p>
  <h3>Persetujuan</h3>${signatures(r)}
  <p class="doc-foot">Nomor ${r.id.slice(0, 8).toUpperCase()}. Dicatat oleh sistem dan sah tanpa tanda tangan.</p></div>`, `${r.title} ${r.employee.full_name} ${r.when}`);

/** Informasi beserta fotonya. PDF disebut namanya saja. */
export async function printPost(p) {
  const photos = p.files.filter((f) => !f.path.endsWith('.pdf'));
  const papers = p.files.filter((f) => f.path.endsWith('.pdf'));
  await prepareUrls(photos.map((f) => f.path));
  const decision = lastDecision(p.flow);
  return printDocument(html`<div class="doc">
    ${letterhead(html`<h2>${POST_CATEGORY[p.category]}</h2><p>${dateTime(p.published_at ?? p.created_at)}</p>`)}
    <h1>${p.title}</h1><p class="doc-by">${p.author.full_name}, ${unitOf(p.author)}${decision && decision.id !== p.author.id && `. Disetujui ${signed(decision)}`}</p>
    <div class="free-text">${withLinks(p.body)}</div>
    ${photos.map((f) => html`<figure><img src="${knownUrl(f.path)}" alt="${f.name}"></figure>`)}
    ${papers.length > 0 && html`<p class="doc-foot">Lampiran: ${papers.map((f) => f.name).join(', ')}.</p>`}</div>`, p.title);
}
