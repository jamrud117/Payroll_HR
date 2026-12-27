// Saldo cuti tahunan, untuk yang sudah punya hak cuti maupun yang masih meminjam

import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateShort, decimal } from '../core/format.js';
import { app } from '../core/store.js';
import { gauge, stat } from './parts.js';

export const isEntitled = (balance, date = today()) => balance.eligible_from <= date;

/** Hari yang masih bisa diajukan untuk tanggal itu: sisa cuti, atau sisa batas pinjam bila haknya belum mulai */
export const leaveLeft = (b, date) => (isEntitled(b, date) ? b.remaining - b.pending : app.settings.leave_advance_max - b.borrowed - b.borrow_pending);

const legend = (items) => html`<p class="legend">${items.filter(([, , n]) => n > 0).map(([tone, label, n]) => html`<span><i class="dot ${tone}"></i>${label} ${decimal(n)}</span>`)}</p>`;

/** Isi panel saldo cuti. self = dibaca oleh pemiliknya sendiri. */
export function balanceView(b, { self = true } = {}) {
  if (isEntitled(b)) {
    const total = b.quota + b.adjustment;
    return html`<p class="figure">${decimal(b.remaining)} <small>dari ${decimal(total)} hari tersisa</small></p>
      ${gauge([['taken', b.used - b.joint], ['joint', b.joint], ['wait', b.pending]], total, `${decimal(b.used)} dari ${decimal(total)} hari cuti sudah dipakai`)}
      ${b.used + b.pending > 0 ? legend([['taken', 'Diambil', b.used - b.joint], ['joint', 'Cuti Bersama', b.joint], ['wait', 'Menunggu', b.pending]]) : html`<p>Belum ada yang dipakai tahun ini.</p>`}`;
  }
  const max = app.settings.leave_advance_max;
  return html`<p>Hak cuti tahunan mulai <b>${dateShort(b.eligible_from)}</b>, setelah ${app.settings.leave_min_service_months} bulan bekerja.</p>
    ${max > 0 && html`<p class="figure" style="margin-top:1.2rem">${decimal(b.borrowed)} <small>dari ${max} hari dipinjam</small></p>
      ${gauge([['taken', b.borrowed - b.borrow_joint], ['joint', b.borrow_joint], ['wait', b.borrow_pending]], max, `${decimal(b.borrowed)} dari ${max} hari sudah dipinjam`)}
      ${b.borrowed + b.borrow_pending > 0 && legend([['taken', 'Diajukan Sendiri', b.borrowed - b.borrow_joint], ['joint', 'Cuti Bersama', b.borrow_joint], ['wait', 'Menunggu', b.borrow_pending]])}
      <p>${self ? html`Sebelum tanggal itu Anda bisa mengajukan <b>Pinjam Cuti</b>. HR yang memutuskan, dan harinya dipotong dari jatah saat hak cuti mulai.` : 'Hari yang dipinjam dipotong dari jatahnya saat hak cuti mulai.'}</p>`}`;
}

export const balanceStat = (b) => (isEntitled(b)
  ? stat('Sisa Cuti', decimal(b.remaining), { unit: `dari ${decimal(b.quota + b.adjustment)} hari` })
  : stat('Cuti Dipinjam', decimal(b.borrowed), { unit: `dari ${app.settings.leave_advance_max} hari` }));

/** Untuk kolom tabel: '9', 'Pinjam 2', atau 'Belum Berhak' */
export const balanceText = (b) => (isEntitled(b) ? decimal(b.remaining) : b.borrowed > 0 ? `Pinjam ${decimal(b.borrowed)}` : 'Belum Berhak');
