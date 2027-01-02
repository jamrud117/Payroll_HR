// Penulisan angka, uang, tanggal, dan jam ala Indonesia. Ditulis sendiri tanpa Intl, yang lambat disiapkan di HP.

import { localOf, now } from './clock.js';
import { asDate } from './date.js';

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** Angka dengan titik ribuan dan paling banyak sekian angka di belakang koma */
function digits(value, places) {
  const n = Number(value) || 0;
  const all = String(Math.round(Number(`${Math.abs(n)}e${places}`)) || 0).padStart(places + 1, '0'); // 7,25 menjadi 725
  const whole = all.slice(0, all.length - places);
  const fraction = all.slice(whole.length).replace(/0+$/, '');
  const text = whole.replace(/\B(?=(\d{3})+$)/g, '.') + (fraction && `,${fraction}`);
  return n < 0 && text !== '0' ? `-${text}` : text;
}
export const number = (value) => digits(value, 0);
export const decimal = (value) => digits(value, 2);
export const rupiah = (value) => number(value).replace(/^(-?)/, '$1Rp');

/** Bagian tanggal: { day: 'Rabu', d: 6, month: 'Januari', y: 2027 } */
function parts(date) {
  const at = asDate(date);
  return { day: DAYS[at.getUTCDay()], d: at.getUTCDate(), month: MONTHS[at.getUTCMonth()], y: at.getUTCFullYear() };
}
const short = (name) => name.slice(0, 3);
const written = (write) => (date) => (date ? write(parts(date)) : '-');

/** 'Rabu, 6 Januari 2027' */
export const dateLong = written(({ day, d, month, y }) => `${day}, ${d} ${month} ${y}`);
/** '6 Jan 2027' */
export const dateShort = written(({ d, month, y }) => `${d} ${short(month)} ${y}`);
/** 'Rab, 6 Jan 2027' */
export const dateFull = written(({ day, d, month, y }) => `${short(day)}, ${d} ${short(month)} ${y}`);
/** 'Rab, 6 Jan' */
export const dayMonth = written(({ day, d, month }) => `${short(day)}, ${d} ${short(month)}`);
/** 'Januari 2027' */
export const monthLong = (month) => `${MONTHS[+month.slice(5, 7) - 1]} ${month.slice(0, 4)}`;
/** '1 - 31 Des 2026', '26 Nov - 25 Des 2026', atau '28 Des 2026 - 3 Jan 2027' */
export function dateRange(from, to) {
  if (from === to) return dateShort(from);
  const start = dateShort(from).split(' ');
  const shared = from.slice(0, 7) === to.slice(0, 7) ? 1 : from.slice(0, 4) === to.slice(0, 4) ? 2 : 3;
  return `${start.slice(0, shared).join(' ')} - ${dateShort(to)}`;
}

/** '08:00:00' menjadi '08.00' */
export const clockText = (time) => (time ? time.slice(0, 5).replace(':', '.') : '-');
/** Jam perusahaan dari waktu server: '07.54' */
export const timeOf = (timestamp) => (timestamp ? clockText(localOf(timestamp).slice(11)) : '-');
/** '27 Des 2026, 15.11' */
export const dateTime = (timestamp) => (timestamp ? `${dateShort(localOf(timestamp).slice(0, 10))}, ${timeOf(timestamp)}` : '-');

/** Untuk tulisan dan komentar: 'Baru saja', '5 menit lalu', '3 jam lalu', lalu tanggalnya */
export function ago(timestamp) {
  const minutes = Math.floor((now() - new Date(timestamp)) / 60000);
  if (minutes < 1) return 'Baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  return minutes < 1440 ? `${Math.floor(minutes / 60)} jam lalu` : dateTime(timestamp);
}

/** 150 menit menjadi '2 jam 30 menit' */
export function duration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest} menit`;
  return rest ? `${hours} jam ${rest} menit` : `${hours} jam`;
}

export function fileSize(bytes) {
  return bytes >= 1048576 ? `${decimal(bytes / 1048576)} MB` : `${number(Math.max(1, bytes / 1024))} KB`;
}

/** 'Senin, Selasa, dan Rabu' */
export const listed = (items) => (items.length < 3 ? items.join(' dan ') : `${items.slice(0, -1).join(', ')}, dan ${items.at(-1)}`);

export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
