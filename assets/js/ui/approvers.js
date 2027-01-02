// Siapa yang akan menyetujui, ditampilkan di form sebelum pengajuannya dikirim

import { $, html, paint } from '../core/dom.js';
import { people } from '../domain/identity.js';
import { previewFlow } from '../services/flows.js';
import { panel } from './parts.js';

const step = (s) => html`<li><b>${s.name}</b>: ${s.mode === 'all' && s.people.length > 1 && 'semuanya, '}${people(s.people, s.mode)}</li>`;

/** Isi <div data-approvers> menurut karyawan dan jenis pengajuan yang sedang dipilih */
export async function showApprovers(root, employee, kind) {
  const box = $('[data-approvers]', root);
  const key = `${employee} ${kind}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const steps = (await previewFlow(employee, kind).catch(() => null))?.steps.filter((s) => s.people.length) ?? [];
  if (box.dataset.key !== key) return; // pilihannya sudah berganti selagi menunggu server
  paint(box, steps.length > 0 && panel('Yang Akan Menyetujui', steps.length > 1 ? html`<ol class="tips is-steps">${steps.map(step)}</ol>` : html`<p>${people(steps[0].people, steps[0].mode)}</p>`));
}
