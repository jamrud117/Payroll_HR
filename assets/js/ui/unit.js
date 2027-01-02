// Pilihan unit organisasi, bertingkat seperti susunannya

import { html } from '../core/dom.js';
import { app } from '../core/store.js';
import { LEVELS } from '../domain/units.js';
import { saveUnit } from '../services/settings.js';
import { formDialog } from './dialog.js';
import { field, optionList, select } from './form.js';

/** [id, nama] semua unit, menjorok sesuai tingkatnya */
export const unitOptions = () => [...app.units.values()].map((u) => [u.id, `${'\u2003'.repeat(u.depth)}${u.name}`]);

/** Nama unit berikut induknya bila namanya saja bisa tertukar: 'SCF, Molded' */
export const unitLabel = ({ level, names }) => names.slice(level === 3 ? -2 : -1).join(', ');

/** 'Management, Logistics, Exim Staff' */
export const unitPath = (id) => app.units.get(id)?.names.join(', ') ?? '';

/** Saring daftar menurut unit. Tidak tampil bila unitnya belum lebih dari satu. */
export const unitFilter = (value, change) => app.units.size > 1
  && html`<select class="input input-sm" aria-label="Unit" data-change="${change}">${optionList([['', 'Semua Unit'], ...unitOptions()], value)}</select>`;

const placeOf = (unit) => Object.fromEntries((app.units.get(unit)?.ids ?? []).map((id) => [app.units.get(id).level, id]));

/** Penempatan karyawan: divisi, departemen, dan seksi yang saling menyaring. Hasilnya di isian tersembunyi unit_id. */
export function placement(unit) {
  const chosen = placeOf(unit);
  const units = [...app.units.values()];
  const choices = {
    1: units.filter((u) => u.level === 1).map((u) => [u.id, u.name]),
    2: units.filter((u) => u.level === 2 && (!chosen[1] || u.parent_id === chosen[1])).map((u) => [u.id, chosen[1] ? u.name : u.names.toReversed().join(', ')]),
    3: units.filter((u) => u.level === 3 && u.parent_id === chosen[2]).map((u) => [u.id, u.name]),
  };
  return html`${[1, 2, 3].map((level) => select({
    name: `unit_${level}`, label: LEVELS[level], value: chosen[level], span: 4, change: 'penempatan', disabled: level === 3 && !chosen[2],
    options: [['', level === 3 && !chosen[2] ? 'Pilih departemen dulu' : '-'], ...choices[level], ['baru', `+ ${LEVELS[level]} Baru`]],
  }))}<input type="hidden" name="unit_id" value="${unit}">`;
}

/** Unit yang terpilih setelah salah satu dari tiga pilihan di atas berubah. Pilihan Baru membuka dialog. */
export async function changePlacement(select, unit) {
  const level = +select.name.slice(-1);
  const chosen = placeOf(unit);
  const above = chosen[level - 1] ?? '';
  if (select.value !== 'baru') return select.value || above || chosen[level - 2] || '';
  return await addUnit(level, above || null) ?? unit;
}

/** Buat satu unit dari dialog. Mengembalikan idnya, atau undefined bila dibatalkan. */
export async function addUnit(level, parent) {
  const inside = app.units.get(parent)?.name;
  const result = await formDialog({
    title: `${LEVELS[level]} Baru`, body: inside && `Di dalam ${LEVELS[level - 1].toLowerCase()} ${inside}.`, yes: 'Tambah',
    fields: field({ name: 'name', label: `Nama ${LEVELS[level]}`, required: true, maxlength: 60 }),
  });
  return result ? saveUnit({ name: result.data.name, level, parent_id: parent }) : undefined;
}
