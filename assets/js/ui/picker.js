// Pemilih karyawan: cari lalu centang satu atau banyak

import { $, $$, html } from '../core/dom.js';

export function employeePicker({ name, employees, selected = [], multiple = true }) {
  const chosen = new Set(selected);
  return html`<div class="picker" data-picker="${multiple ? 'banyak' : 'satu'}">
    <div class="picker-top"><input type="search" placeholder="Cari Nama, ID, Atau Departemen" aria-label="Cari Karyawan" data-picker-search>${multiple && html`<button type="button" class="link" data-picker-all>${chosen.size && chosen.size === employees.length ? 'Kosongkan' : 'Pilih Semua'}</button>`}</div>
    <div class="picker-list">${employees.map((e) => html`<label class="check" data-text="${`${e.full_name} ${e.employee_no} ${e.department ?? ''}`.toLowerCase()}">
      <input type="${multiple ? 'checkbox' : 'radio'}" name="${name}" value="${e.id}" ${chosen.has(e.id) && 'checked'}><span>${e.full_name} <span class="muted">${e.employee_no}${e.department && `, ${e.department}`}</span></span></label>`)}</div>
    ${multiple && html`<p class="picker-foot" data-picker-count>${chosen.size} karyawan dipilih</p>`}
  </div><p class="error"></p>`;
}

const visible = (box) => $$('.picker-list .check:not([hidden]) input', box);

function count(box) {
  const total = $$('.picker-list input:checked', box).length;
  const label = $('[data-picker-count]', box);
  if (label) label.textContent = `${total} karyawan dipilih`;
}

document.addEventListener('input', (event) => {
  const box = event.target.closest?.('.picker');
  if (!box) return;
  if (event.target.matches('[data-picker-search]')) {
    const words = event.target.value.toLowerCase().split(/\s+/).filter(Boolean);
    $$('.picker-list .check', box).forEach((row) => { row.hidden = !words.every((w) => row.dataset.text.includes(w)); });
  } else count(box);
});

document.addEventListener('click', (event) => {
  if (!event.target.matches?.('[data-picker-all]')) return;
  const box = event.target.closest('.picker');
  const inputs = visible(box);
  const fill = inputs.some((i) => !i.checked);
  inputs.forEach((i) => { i.checked = fill; });
  event.target.textContent = fill ? 'Kosongkan' : 'Pilih Semua';
  count(box);
  box.dispatchEvent(new Event('change', { bubbles: true }));
});
