// Upah lembur. Semua pengalinya dibaca dari aturan penggajian (rules.overtime), jadi bisa mengikuti perubahan peraturan.

import { decimal } from '../core/format.js';

const LABEL = { workday: 'hari kerja', holiday5: 'hari libur', holiday6: 'hari libur', holiday6_short: 'hari libur di hari kerja terpendek' };
const isHoliday = (pattern) => pattern !== 'workday';
export const patternLabel = (pattern) => LABEL[pattern];

/**
 * Upah sejam = dasar upah dibagi 173. Dasarnya gaji pokok dan tunjangan tetap, dan tidak boleh
 * kurang dari 75% seluruh upah bila ada tunjangan tidak tetap seperti uang makan.
 * @param wage { basic, fixed, total }
 */
export function hourlyWage(wage, { base, divisor, floor }) {
  const own = base === 'basic' ? wage.basic : wage.fixed;
  return Math.max(own, (wage.total ?? 0) * (floor || 0) / 100) / (divisor || 173);
}

/** [[1, 1.5], [null, 2]] menjadi '1 jam pertama 1,5 kali, sisanya 2 kali' */
export const tiersText = (tiers) => tiers.map(([size, factor], i) => `${size == null ? (i ? 'sisanya' : 'semua jam') : `${decimal(size)} jam ${i ? 'berikutnya' : 'pertama'}`} ${decimal(factor)} kali`).join(', ');

/** Jam yang dibayar setelah dibulatkan ke bawah per sekian menit. step 0 berarti dihitung persis. */
const paidHours = (hours, step) => (step ? Math.floor(hours * 60 / step + 1e-9) * step / 60 : hours);

/** Bobot satu lembur: 2 jam di hari kerja = 1,5 + 2 = 3,5 jam upah. first = jenjang pertama, rest = jenjang berikutnya. */
export function weighOvertime(hours, pattern, rules) {
  const paid = paidHours(Number(hours), rules.step);
  let left = paid;
  const parts = rules[pattern].map(([size, factor]) => {
    const part = size == null ? left : Math.min(left, size);
    left -= part;
    return [part, part * factor];
  });
  const rest = parts.slice(1);
  return { hours: paid, first: parts[0][1], firstHours: parts[0][0], rest: rest.reduce((t, [, w]) => t + w, 0), restHours: rest.reduce((t, [h]) => t + h, 0) };
}

/** Berapa kali uang makan lembur dibayar: satu untuk setiap akumulasi N jam dalam satu periode */
export const mealCount = (hours, rules) => (rules.meal_hours > 0 ? Math.floor(hours / rules.meal_hours + 1e-9) : 0);

/** Jumlahkan semua lembur satu periode. records = [{ hours, pattern }] */
export function summarizeOvertime(records, rules) {
  const total = { weekdayHours: 0, holidayHours: 0, workday: 0, holiday: 0, holidayHoursFirst: 0, extra: 0, extraHours: 0 };
  for (const { hours, pattern } of records) {
    const w = weighOvertime(hours, pattern, rules);
    if (isHoliday(pattern)) {
      total.holidayHours += w.hours;
      total.holiday += w.first;
      total.holidayHoursFirst += w.firstHours;
      total.extra += w.rest;
      total.extraHours += w.restHours;
    } else {
      total.weekdayHours += w.hours;
      total.workday += w.first + w.rest;
    }
  }
  return total;
}

/** Senin pada minggu tanggal itu, sebagai kunci pengelompokan per minggu */
const weekOf = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() || 7) - 1));
  return day.toISOString().slice(0, 10);
};
const most = (records, key) => {
  const sums = new Map();
  for (const r of records) sums.set(key(r), (sums.get(key(r)) ?? 0) + Number(r.hours));
  return Math.max(0, ...sums.values());
};
/** Jam lembur hari kerja terbanyak dalam sehari dan seminggu, untuk dibandingkan dengan batas 4 dan 18 jam */
export function overtimePeaks(records) {
  const workdays = records.filter((r) => !isHoliday(r.pattern));
  return { day: most(workdays, (r) => r.work_date), week: most(workdays, (r) => weekOf(r.work_date)) };
}
