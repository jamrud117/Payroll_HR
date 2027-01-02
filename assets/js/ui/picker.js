// Pemilih karyawan: saring per unit atau cari namanya, lalu centang

import { $, $$, html } from '../core/dom.js';
import { app } from '../core/store.js';
import { optionList } from './form.js';
import { unitOptions } from './unit.js';

/**
 * @param unit unit yang langsung tersaring, misalnya saat dibuka dari halaman unit itu
 * @param note (karyawan) => keterangan di samping namanya. Bawaannya ID dan unitnya.
 */
export function employeePicker({ name, employees, selected = [], required = true, unit = '', note = (e) => [e.employee_no, e.department].filter(Boolean).join(', ') }) {
  const chosen = new Set(selected);
  const used = new Set(employees.flatMap((e) => app.units.get(e.unit_id)?.ids ?? []));
  const options = unitOptions().filter(([id]) => used.has(id));
  const shown = (e) => !unit || app.units.get(e.unit_id)?.ids.includes(unit);
  return html`<div class="picker" ${required && html`data-required="Pilih minimal satu karyawan."`}>
    <div class="picker-top">${options.length > 1 && html`<select class="input input-sm" aria-label="Unit" data-picker-unit>${optionList([['', 'Semua Unit'], ...options], unit)}</select>`}<input type="search" placeholder="Cari Nama Atau ID" aria-label="Cari Karyawan" data-picker-search><button type="button" class="link" data-picker-all>${chosen.size && chosen.size === employees.length ? 'Kosongkan' : 'Pilih Semua'}</button></div>
    <div class="picker-list">${employees.map((e) => html`<label class="check" data-text="${`${e.full_name} ${e.employee_no} ${e.department ?? ''}`.toLowerCase()}" data-units="${app.units.get(e.unit_id)?.ids.join(' ')}" ${!shown(e) && 'hidden'}>
      <input type="checkbox" name="${name}" value="${e.id}" ${chosen.has(e.id) && 'checked'}><span>${e.full_name} <span class="muted">${note(e)}</span></span></label>`)}<p class="hint" data-picker-empty ${employees.some(shown) && 'hidden'}>Tidak ada karyawan yang cocok.</p></div>
    <p class="picker-foot" data-picker-count>${chosen.size} karyawan dipilih</p>
  </div><p class="error"></p>`;
}

const visible = (box) => $$('.picker-list .check:not([hidden]) input', box);

const count = (box) => { $('[data-picker-count]', box).textContent = `${$$('.picker-list input:checked', box).length} karyawan dipilih`; };

document.addEventListener('input', (event) => {
  const box = event.target.closest?.('.picker:has([data-picker-count])');
  if (!box) return;
  if (event.target.matches('[data-picker-search], [data-picker-unit]')) {
    const words = $('[data-picker-search]', box).value.toLowerCase().split(/\s+/).filter(Boolean);
    const unit = $('[data-picker-unit]', box)?.value;
    $$('.picker-list .check', box).forEach((row) => { row.hidden = !(words.every((w) => row.dataset.text.includes(w)) && (!unit || row.dataset.units.includes(unit))); });
    $('[data-picker-empty]', box).hidden = visible(box).length > 0;
    $('[data-picker-all]', box).textContent = visible(box).length && visible(box).every((i) => i.checked) ? 'Kosongkan' : 'Pilih Semua';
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
