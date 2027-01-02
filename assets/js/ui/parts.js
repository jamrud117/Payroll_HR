// Potongan tampilan kecil yang berulang di banyak halaman

import { html } from '../core/dom.js';
import { initials, monthLong } from '../core/format.js';
import { addDays, addMonths } from '../core/date.js';
import { REQUEST_STATUS, STATUS } from '../domain/status.js';
import { icon } from './icon.js';
import { pick } from './pick.js';

export const pill = (label, tone = 'netral') => html`<span class="pill ${tone}">${label}</span>`;
export const requestPill = (status) => pill(REQUEST_STATUS[status].label, REQUEST_STATUS[status].tone);

/** Status kehadiran satu baris absensi, termasuk telat */
export function attendancePill(record, leaveTypes) {
  const s = STATUS[record.status];
  const label = record.leave_type && record.status === 'cuti_khusus' ? leaveTypes?.get(record.leave_type)?.name ?? s.label : s.label;
  return html`${pill(label, s.tone)}${record.late_minutes > 0 && html` ${pill(`Telat ${record.late_minutes} mnt`, 'telat')}`}`;
}

export const avatar = (name, cls = '') => html`<span class="avatar ${cls}" aria-hidden="true">${initials(name)}</span>`;

export function person(employee, { href, note } = {}) {
  const content = html`${avatar(employee.full_name)}<span><b>${employee.full_name}</b><small>${note ?? employee.employee_no}</small></span>`;
  return href ? html`<a class="person" href="${href}">${content}</a>` : html`<span class="person">${content}</span>`;
}

/** Keadaan kosong. page: pesannya mengisi seluruh halaman, jadi judulnya judul halaman. */
export const empty = (title, text, { name = 'file', action, page } = {}) => html`<div class="empty">${icon(name)}${page ? html`<h1 tabindex="-1">${title}</h1>` : html`<b>${title}</b>`}${text && html`<p>${text}</p>`}${action}</div>`;

export const notice = (content, { tone = '', name = 'info' } = {}) => html`<div class="notice ${tone}">${icon(name)}<div>${content}</div></div>`;

export const pageHead = (title, { note, actions, back } = {}) => html`<header class="page-head">
  <div>${back && html`<a class="crumb" href="${back[0]}">${icon('back', 'icon-sm')}${back[1]}</a>`}<h1 tabindex="-1">${title}</h1>${note && html`<p>${note}</p>`}</div>
  ${actions && html`<div class="page-actions">${actions}</div>`}
</header>`;

/**
 * Halaman dua bidang: kertas kerja dan panel pendamping.
 * kind 'form' membatasi lebar isian; 'late' untuk tabel lebar, panelnya baru ke kanan di layar yang lebih lebar.
 */
export const board = (main, side, kind) => html`<div class="board ${kind && `is-${kind}`}"><div class="board-main">${main}</div><aside class="board-side" aria-label="Panel Pendamping"><div class="panels">${side}</div></aside></div>`;

export const panel = (title, content, link) => html`<section class="panel"><div class="panel-head"><h2>${title}</h2>${link && html`<a class="link" href="${link[0]}">${link[1]}</a>`}</div>${content}</section>`;

/** Penggaris berkotak. parts = [[kelas, jumlah], ...]; satu kotak mewakili satu hari atau satu orang. */
export function gauge(parts, total, label) {
  const filled = parts.reduce((sum, [, n]) => sum + n, 0);
  const n = Math.max(1, total, filled);
  return html`<div class="gauge ${n > 45 && 'is-solid'}" style="--n:${n}" role="img" aria-label="${label}">${parts.map(([tone, count]) => count > 0 && html`<i class="${tone}" style="--d:${count}"></i>`)}</div>`;
}

export const stat = (label, value, { unit, dot } = {}) => html`<div class="stat"><dt>${dot && html`<i class="dot ${dot}"></i>`}${label}</dt><dd>${value}${unit && html` <small>${unit}</small>`}</dd></div>`;

export const pairs = (items) => html`<dl class="pairs">${items.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || '-'}</dd></div>`)}</dl>`;

/** Pemilih bulan dengan tombol mundur dan maju */
export const monthStepper = (month, action = 'bulan') => html`<div class="stepper">
  <button type="button" class="icon-btn" data-do="${action}" data-value="${addMonths(month, -1)}" aria-label="Bulan Sebelumnya">${icon('left')}</button>
  ${pick('month', month, html`<input class="input" type="month" value="${month}" aria-label="Pilih Bulan, ${monthLong(month)}" data-change="${action}">`)}
  <button type="button" class="icon-btn" data-do="${action}" data-value="${addMonths(month, 1)}" aria-label="Bulan Berikutnya">${icon('right')}</button>
</div>`;

export const dateStepper = (date, action = 'tanggal') => html`<div class="stepper">
  <button type="button" class="icon-btn" data-do="${action}" data-value="${addDays(date, -1)}" aria-label="Hari Sebelumnya">${icon('left')}</button>
  ${pick('date', date, html`<input class="input" type="date" value="${date}" aria-label="Pilih Tanggal" data-change="${action}">`)}
  <button type="button" class="icon-btn" data-do="${action}" data-value="${addDays(date, 1)}" aria-label="Hari Berikutnya">${icon('right')}</button>
</div>`;

/** Huruf status di matriks bulanan */
export const mark = (letter, tone) => html`<b class="mark ${tone}">${letter}</b>`;

/** Bagi daftar panjang menjadi halaman */
export function paginate(rows, page, size = 25) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page || 1), pages);
  const from = (current - 1) * size;
  return {
    rows: rows.slice(from, from + size),
    bar: pages > 1 && html`<div class="pager"><span>${from + 1}-${Math.min(from + size, rows.length)} dari ${rows.length}</span><div>
      <button class="btn btn-quiet btn-sm" data-do="halaman" data-value="${current - 1}" ${current === 1 && 'disabled'}>Sebelumnya</button>
      <button class="btn btn-quiet btn-sm" data-do="halaman" data-value="${current + 1}" ${current === pages && 'disabled'}>Berikutnya</button></div></div>`,
  };
}
