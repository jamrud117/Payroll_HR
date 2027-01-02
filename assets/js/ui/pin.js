// Sematan di atas daftar, dengan batas waktu atau selamanya. Dipakai di Informasi dan Kritik Dan Saran.

import { $, html } from '../core/dom.js';
import { endOfDay, now, today } from '../core/clock.js';
import { addDays } from '../core/date.js';
import { dateTime } from '../core/format.js';
import { formDialog } from './dialog.js';
import { field } from './form.js';

const LENGTHS = [['1', '1 Hari'], ['3', '3 Hari'], ['7', '1 Minggu'], ['30', '1 Bulan'], ['tanggal', 'Sampai Tanggal'], ['selamanya', 'Selamanya']];

/** 'Disematkan sampai 9 Jan 2027, 14.00' */
export const pinText = ({ pinned_until: until }) => (until ? `Disematkan sampai ${dateTime(until)}` : 'Disematkan');

/** Tanyakan lamanya. Mengembalikan { until } dengan until null berarti selamanya, atau null bila dibatalkan. */
export async function askPin() {
  const result = await formDialog({
    title: 'Sematkan Di Atas', body: 'Setelah batas waktunya lewat, sematannya lepas sendiri.', yes: 'Sematkan',
    fields: html`<div class="field"><span class="label">Berapa Lama</span><div class="chips">${LENGTHS.map(([value, label]) => html`<label class="chip"><input type="radio" name="lama" value="${value}" ${value === '7' && 'checked'}>${label}</label>`)}</div></div>
    <div data-date hidden>${field({ name: 'date', type: 'date', label: 'Sampai Akhir Hari', value: addDays(today(), 7), min: today() })}</div>`,
    onOpen: (box) => box.addEventListener('change', () => { $('[data-date]', box).hidden = $('[name="lama"]:checked', box).value !== 'tanggal'; }),
  });
  if (!result) return null;
  const { lama, date } = result.data;
  if (lama === 'selamanya') return { until: null };
  return { until: lama === 'tanggal' ? endOfDay(date || today()) : new Date(+now() + lama * 86400000).toISOString() };
}
