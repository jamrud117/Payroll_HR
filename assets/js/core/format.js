// Penulisan angka, uang, tanggal, dan jam ala Indonesia

import { asDate } from './date.js';
import { now, timezone } from './clock.js';

const intl = (options) => new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', ...options });
const LONG = intl({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const SHORT = intl({ day: 'numeric', month: 'short', year: 'numeric' });
const FULL = intl({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const DAY_MONTH = intl({ weekday: 'short', day: 'numeric', month: 'short' });
const MONTH = intl({ month: 'long', year: 'numeric' });
const INTEGER = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

export const number = (value) => INTEGER.format(Number(value) || 0);
export const decimal = (value) => DECIMAL.format(Number(value) || 0);
export const rupiah = (value) => {
  const n = Math.round(Number(value) || 0);
  return `${n < 0 ? '-' : ''}Rp${INTEGER.format(Math.abs(n))}`;
};

export const dateLong = (date) => (date ? LONG.format(asDate(date)) : '-');
export const dateShort = (date) => (date ? SHORT.format(asDate(date)) : '-');
/** 'Rab, 6 Jan 2027' */
export const dateFull = (date) => (date ? FULL.format(asDate(date)) : '-');
export const dayMonth = (date) => (date ? DAY_MONTH.format(asDate(date)) : '-');
export const monthLong = (month) => MONTH.format(asDate(`${month.slice(0, 7)}-01`));
export const dateRange = (from, to) => (from === to ? dateShort(from) : `${dateShort(from)} - ${dateShort(to)}`);

/** '08:00:00' menjadi '08.00' */
export const clockText = (time) => (time ? time.slice(0, 5).replace(':', '.') : '-');

/** Jam lokal perusahaan dari waktu server */
export function timeOf(timestamp) {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleTimeString('en-GB', { timeZone: timezone(), hour: '2-digit', minute: '2-digit' }).replace(':', '.');
}

export function dateTime(timestamp) {
  if (!timestamp) return '-';
  const date = new Date(timestamp).toLocaleDateString('id-ID', { timeZone: timezone(), day: 'numeric', month: 'short', year: 'numeric' });
  return `${date}, ${timeOf(timestamp)}`;
}

/** Untuk tulisan dan komentar: 'Baru Saja', '5 menit lalu', '3 jam lalu', lalu tanggalnya */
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

export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
