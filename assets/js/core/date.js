// Tanggal disimpan sebagai teks 'YYYY-MM-DD' supaya tidak bergeser karena zona waktu.

const DAY = 86400000;
const toUtc = (date) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

export const asDate = (date) => new Date(toUtc(date));
export const addDays = (date, n) => fromUtc(toUtc(date) + n * DAY);
export const diffDays = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY);
/** 1 = Senin sampai 7 = Minggu */
export const weekday = (date) => new Date(toUtc(date)).getUTCDay() || 7;

export const monthStart = (month) => `${month.slice(0, 7)}-01`;
export function addMonths(month, n) {
  const index = +month.slice(0, 4) * 12 + +month.slice(5, 7) - 1 + n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export const monthEnd = (month) => addDays(monthStart(addMonths(month, 1)), -1);

export function eachDay(from, to) {
  const days = [];
  for (let ms = toUtc(from), end = toUtc(to); ms <= end; ms += DAY) days.push(fromUtc(ms));
  return days;
}

/** Tanggal yang sama n bulan kemudian, atau hari terakhir bulan itu: 31 Agu + 6 bulan = 28 Feb */
export function shiftMonths(date, n) {
  const end = monthEnd(addMonths(date, n));
  const same = end.slice(0, 8) + date.slice(8, 10);
  return same < end ? same : end;
}

/** Selisih bulan penuh antara dua tanggal, untuk masa kerja */
export function fullMonths(from, to) {
  const months = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7));
  return Math.max(0, +to.slice(8, 10) < +from.slice(8, 10) ? months - 1 : months);
}
