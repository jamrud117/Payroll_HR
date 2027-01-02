// Isian form: satu cara menulis label, bantuan, dan pesan salah di seluruh aplikasi

import { $, $$, html } from '../core/dom.js';
import { dateShort, number } from '../core/format.js';
import { help as helpButton, icon } from './icon.js';
import { isPick, pick } from './pick.js';

let sequence = 0;

/** Bungkus label + isian + pesan salah. `control` menerima id dan mengembalikan elemen isian. */
function wrap({ label, optional, help, hint, span, control }) {
  const id = `f${++sequence}`;
  return html`<div class="field ${span && `c-${span}`}">
    ${label && html`<div class="label"><label for="${id}">${label}</label>${optional && html`<span class="opt">(opsional)</span>`}${help && helpButton(help)}</div>`}
    ${control(id)}
    ${hint && html`<p class="hint">${hint}</p>`}<p class="error" id="${id}-e"></p>
  </div>`;
}

export function field({ name, type = 'text', value = '', required, placeholder, min, max, step, maxlength, autocomplete, inputmode, readonly, disabled, change, input, suffix, list, ...rest }) {
  return wrap({
    ...rest,
    optional: rest.optional ?? false,
    control: (id) => {
      const box = html`<input class="input" id="${id}" name="${name}" type="${type}" value="${value ?? ''}" aria-describedby="${id}-e"
        ${required && 'required'} ${readonly && 'readonly'} ${disabled && 'disabled'} ${placeholder && html`placeholder="${placeholder}"`}
        ${min != null && html`min="${min}"`} ${max != null && html`max="${max}"`} ${step != null && html`step="${step}"`} ${maxlength && html`maxlength="${maxlength}"`}
        ${autocomplete && html`autocomplete="${autocomplete}"`} ${inputmode && html`inputmode="${inputmode}"`} ${list && html`list="${list}"`}
        ${change && html`data-change="${change}"`} ${input && html`data-input="${input}"`}>`;
      if (isPick(type)) return pick(type, value, box);
      return suffix ? html`<div class="input-suffix">${box}<span>${suffix}</span></div>` : box;
    },
  });
}

/** Isian rupiah dengan pemisah ribuan otomatis. suffix menjelaskan satuannya, misalnya 'per hari'. */
export function money({ name, value = 0, suffix, input, ...rest }) {
  return wrap({
    ...rest,
    control: (id) => html`<div class="input-suffix"><span>Rp</span><input class="input input-money" id="${id}" name="${name}" inputmode="numeric" data-money value="${number(value)}" aria-describedby="${id}-e" ${input && html`data-input="${input}"`}>${suffix && html`<span>${suffix}</span>`}</div>`,
  });
}

/** options: array berisi [nilai, teks] atau teks saja */
export function select({ name, value = '', options, required, change, disabled, ...rest }) {
  return wrap({
    ...rest,
    control: (id) => html`<select class="input" id="${id}" name="${name}" aria-describedby="${id}-e" ${required && 'required'} ${disabled && 'disabled'} ${change && html`data-change="${change}"`}>${optionList(options, value)}</select>`,
  });
}

export const optionList = (options, value) => options.map((option) => {
  const [key, text] = Array.isArray(option) ? option : [option, option];
  return html`<option value="${key}" ${String(key) === String(value ?? '') && 'selected'}>${text}</option>`;
});

export function textarea({ name, value = '', required, placeholder, maxlength = 1000, rows, input, ...rest }) {
  return wrap({
    ...rest,
    control: (id) => html`<textarea class="input" id="${id}" name="${name}" maxlength="${maxlength}" aria-describedby="${id}-e" ${rows && html`rows="${rows}"`} ${required && 'required'} ${placeholder && html`placeholder="${placeholder}"`} ${input && html`data-input="${input}"`}>${value}</textarea>`,
  });
}

export function password({ name, label, autocomplete = 'new-password', ...rest }) {
  return wrap({
    ...rest,
    label,
    control: (id) => html`<div class="input-suffix"><div class="input-wrap" style="flex:1"><input class="input" style="padding-left:1.2rem;padding-right:4.4rem" id="${id}" name="${name}" type="password" autocomplete="${autocomplete}" required aria-describedby="${id}-e"><button type="button" class="icon-btn" data-peek aria-label="Tampilkan Password">${icon('eye')}</button></div></div>`,
  });
}

export const checkbox = ({ name, label, note, checked, value = 'ya', change }) => html`<label class="check"><input type="checkbox" name="${name}" value="${value}" ${checked && 'checked'} ${change && html`data-change="${change}"`}><span>${label}${note && html`<small>${note}</small>`}</span></label>`;

export function toggle({ name, label, checked, help, change }) {
  // `for` wajib ada: tanpa itu label menunjuk ke tombol "?" di dalamnya, bukan ke sakelarnya
  const id = `f${++sequence}`;
  return html`<label class="switch" for="${id}"><span style="display:flex;align-items:center;gap:.7rem">${label}${help && helpButton(help)}</span><input type="checkbox" role="switch" id="${id}" name="${name}" value="ya" ${checked && 'checked'} ${change && html`data-change="${change}"`}></label>`;
}

export const section = (title, note, content) => html`<section class="form-section"><header><h2>${title}</h2>${note && html`<p>${note}</p>`}</header><div>${content}</div></section>`;

export const searchBox = ({ value = '', placeholder = 'Cari', input }) => html`<div class="input-wrap">${icon('search')}<input class="input input-sm" type="search" value="${value}" placeholder="${placeholder}" aria-label="${placeholder}" data-input="${input}"></div>`;

// Membaca dan memeriksa --------------------------------------------------------------------------------

export const parseMoney = (text) => {
  const digits = String(text).replace(/[^\d-]/g, '');
  return digits === '' || digits === '-' ? 0 : Number(digits);
};

/** Isi form sebagai objek: uang jadi angka, centang jadi true/false */
export function readForm(form) {
  const data = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') data[el.name] = el.checked;
    else if (el.type === 'radio') {
      if (el.checked) data[el.name] = el.value;
    } else if (el.type === 'file') data[el.name] = el.files[0] ?? null;
    else if ('money' in el.dataset) data[el.name] = parseMoney(el.value);
    else data[el.name] = el.value.trim();
  }
  return data;
}

function complaint(el) {
  const v = el.validity;
  if (v.valueMissing) return el.tagName === 'SELECT' || el.type === 'radio' ? 'Pilih salah satu.' : 'Wajib diisi.';
  if (v.typeMismatch) return 'Format email belum benar.';
  if (v.rangeUnderflow) return el.type === 'date' ? `Paling awal ${dateShort(el.min)}.` : `Paling kecil ${el.min}.`;
  if (v.rangeOverflow) return el.type === 'date' ? `Paling akhir ${dateShort(el.max)}.` : `Paling besar ${el.max}.`;
  if (v.badInput || v.stepMismatch) return 'Isi dengan angka yang benar.';
  return v.valid ? '' : el.validationMessage;
}

export function setError(form, name, message) {
  const el = form.elements[name];
  const target = el instanceof RadioNodeList ? el[0] : el;
  const box = target?.closest('.field')?.querySelector('.error');
  if (box) box.textContent = message;
  target?.setAttribute('aria-invalid', message ? 'true' : 'false');
  return target;
}

/** Periksa seluruh form. `rules` = { nama: (data) => 'pesan' | '' } untuk aturan tambahan. */
export function validate(form, rules = {}) {
  const data = readForm(form);
  let first = null;
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    const message = complaint(el) || rules[el.name]?.(data) || '';
    setError(form, el.name, message);
    if (message && !first) first = el;
  }
  // Daftar centang yang harus terisi minimal satu. Pesannya tampil tepat di bawah daftarnya.
  for (const group of $$('[data-required]', form)) {
    const message = $('input:checked', group) ? '' : group.dataset.required;
    group.nextElementSibling.textContent = message;
    if (message) first ??= $('input', group);
  }
  if (first) {
    first.focus({ preventScroll: true });
    (first.closest('.field') ?? first).scrollIntoView({ block: 'center', behavior: 'smooth' });
    return null;
  }
  return data;
}

// Perilaku umum isian ----------------------------------------------------------------------------------

document.addEventListener('input', (event) => {
  const el = event.target;
  if (el.dataset?.money != null) {
    const right = el.value.length - el.selectionEnd;
    const negative = 'signed' in el.dataset && el.value.trim().startsWith('-');
    const digits = el.value.replace(/\D/g, '').slice(0, 13);
    el.value = (negative ? '-' : '') + (digits ? number(digits) : '');
    const caret = Math.max(0, el.value.length - right);
    el.setSelectionRange(caret, caret);
  }
  const error = el.closest?.('.field')?.querySelector('.error');
  if (error?.textContent) {
    error.textContent = '';
    el.removeAttribute('aria-invalid');
  }
});

document.addEventListener('change', (event) => {
  const group = event.target.closest?.('[data-required]');
  if (group) group.nextElementSibling.textContent = '';
});

document.addEventListener('focusin', (event) => {
  if (event.target.dataset?.money != null && event.target.value === '0') event.target.select();
});

document.addEventListener('focusout', (event) => {
  if (event.target.dataset?.money != null && event.target.value.trim() === '') event.target.value = '0';
});

document.addEventListener('click', (event) => {
  const peek = event.target.closest?.('[data-peek]');
  if (!peek) return;
  const input = $('input', peek.parentElement);
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  peek.innerHTML = String(icon(show ? 'eye-off' : 'eye'));
  peek.setAttribute('aria-label', show ? 'Sembunyikan Password' : 'Tampilkan Password');
});

export const checkedValues = (root, name) => $$(`input[name="${name}"]:checked`, root).map((el) => el.value);
