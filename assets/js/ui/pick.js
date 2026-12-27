// Isian tanggal, bulan, dan jam.
// Browser menuliskannya menurut bahasa komputer, jadi "01/06/2027" bisa terbaca 6 Januari atau 1 Juni.
// Di sini nilainya selalu ditampilkan dalam bahasa Indonesia; pemilih bawaan browser tetap dipakai saat diklik.

import { html } from '../core/dom.js';
import { clockText, dateFull, monthLong } from '../core/format.js';

const KINDS = {
  date: { write: dateFull, blank: 'Pilih Tanggal' },
  month: { write: monthLong, blank: 'Pilih Bulan' },
  time: { write: clockText, blank: 'Pilih Jam' },
};
export const isPick = (type) => type in KINDS;

const textOf = (type, value) => (value ? KINDS[type].write(value) : KINDS[type].blank);

export const pick = (type, value, input) => html`<span class="pick">${input}<span class="pick-text ${!value && 'is-blank'}" aria-hidden="true">${textOf(type, value)}</span></span>`;

function show(input) {
  const text = input.nextElementSibling;
  if (!text?.classList.contains('pick-text')) return;
  text.textContent = textOf(input.type, input.value);
  text.classList.toggle('is-blank', !input.value);
}

/** Ubah nilai isian dari kode, termasuk tulisannya */
export function setValue(input, value) {
  input.value = value;
  show(input);
}

for (const type of ['input', 'change']) document.addEventListener(type, (event) => event.target.parentElement?.classList.contains('pick') && show(event.target), true);

// Klik di mana pun pada isian membuka pemilihnya, tidak hanya ikonnya
document.addEventListener('click', (event) => {
  const el = event.target;
  if (!el.parentElement?.classList.contains('pick') || el.readOnly || el.disabled) return;
  try { el.showPicker(); } catch { /* browser lama: pemilih dibuka lewat ikonnya */ }
});
