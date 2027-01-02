// Isian aturan. Nama isiannya adalah letak nilainya di dalam aturan, misalnya 'bpjs.health',
// jadi satu fungsi cukup untuk membaca semuanya.

import { html } from '../../../core/dom.js';
import { decimal, rupiah } from '../../../core/format.js';
import { tiersText } from '../../../domain/overtime.js';
import { isCustom, LAW, OFFICIAL, valueAt } from '../../../domain/rules.js';
import { field, money, select, toggle } from '../../../ui/form.js';
import { icon } from '../../../ui/icon.js';

const write = (value, unit) => (Array.isArray(value) ? tiersText(value) : unit === 'Rp' ? rupiah(value) : `${decimal(value)}${unit ? `${unit === '%' ? '' : ' '}${unit}` : ''}`);

/** Angka resmi dan dasar hukumnya, dengan jalan kembali bila perusahaan memakai angka sendiri. range = angkanya boleh dipilih menurut peraturan. */
const law = (rules, path, text, range) => html`<p class="law ${!range && isCustom(rules, path) && 'is-custom'}" data-law="${range ? '' : path}"><span>${range ? `${range}, ${LAW[path]}` : LAW[path] ? `Resmi ${text}, ${LAW[path]}` : `Bawaan ${text}`}</span><button type="button" class="link" data-do="resmi" data-path="${path}">Kembalikan</button></p>`;

const wrap = (rules, path, text, control, span = 6, range) => html`<div class="c-${span}">${control}${law(rules, path, text, range)}</div>`;

export const numberRule = (rules, path, label, { unit = '', span, ...rest } = {}) => wrap(rules, path, write(valueAt(OFFICIAL, path), unit),
  field({ name: path, type: 'number', label, value: valueAt(rules, path), min: 0, step: 'any', suffix: unit, required: true, input: 'isi', ...rest }), span);

export const moneyRule = (rules, path, label, { span, ...rest } = {}) => wrap(rules, path, write(valueAt(OFFICIAL, path), 'Rp'),
  money({ name: path, label, value: valueAt(rules, path), input: 'isi', ...rest }), span);

export function choiceRule(rules, path, label, options, { span, range, ...rest } = {}) {
  const value = valueAt(rules, path);
  const text = (wanted) => options.find(([key]) => String(key) === String(wanted))?.[1] ?? decimal(wanted);
  const shown = options.some(([key]) => String(key) === String(value)) ? options : [...options, [value, decimal(value)]];
  return wrap(rules, path, text(valueAt(OFFICIAL, path)), select({ name: path, label, value, options: shown, change: 'isi', ...rest }), span, range);
}

export const switchRule = (rules, path, label, help) => toggle({ name: path, label, checked: valueAt(rules, path), change: 'isi', help });

/** Jenjang pengali lembur: sekian jam pertama sekian kali, dan seterusnya */
export const tiersRule = (rules, path, label, help) => html`<div class="tiers"><div class="label">${label}${help}</div>
  ${valueAt(rules, path).map(([size, factor], i, all) => html`<div class="tier">
    ${size == null ? html`<span class="tier-rest">${i ? 'Sisanya' : 'Semua jam'}</span>` : html`<input class="input input-sm" type="number" name="${path}.${i}.0" value="${size}" min="0.5" max="24" step="0.5" required data-input="isi" aria-label="Jam Jenjang ${i + 1}"><span>jam ${i ? 'berikutnya' : 'pertama'}</span>`}
    <input class="input input-sm" type="number" name="${path}.${i}.1" value="${factor}" min="0" max="20" step="0.25" required data-input="isi" aria-label="Pengali Jenjang ${i + 1}"><span>kali</span>
    ${size != null && html`<button type="button" class="icon-btn" data-do="buangJenjang" data-path="${path}" data-index="${i}" aria-label="Hapus Jenjang ${i + 1}">${icon('trash', 'icon-sm')}</button>`}</div>`)}
  <button type="button" class="link" data-do="tambahJenjang" data-path="${path}">Tambah Jenjang</button>${law(rules, path, tiersText(valueAt(OFFICIAL, path)))}</div>`;
