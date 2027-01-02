// Hitungan murni pengaturan libur: tanggal mana saja yang terpilih, dan saldo cuti siapa yang tidak cukup

import { diffDays, eachDay, weekday } from '../core/date.js';
import { dateRange, listed } from '../core/format.js';

const MAX_RANGE = 400;
export const WEEKDAY = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/** Semua tanggal di rentang itu, atau hanya hari tertentu bila harinya dipilih */
export const planDates = ({ start_date: from, end_date: to, weekdays }) => (from && to && to >= from && diffDays(from, to) <= MAX_RANGE
  ? eachDay(from, to).filter((d) => !weekdays.length || weekdays.includes(weekday(d))) : []);

/** Tanggal yang benar-benar berubah: libur hanya berarti di hari kerja, masuk hanya berarti di hari libur */
export const changedDates = (plan, isWorkday) => planDates(plan).filter((d) => isWorkday(d) === (plan.effect !== 'masuk'));

/** 'Setiap Sabtu, 2 - 30 Jan 2027' */
export const planWhen = ({ weekdays, start_date: from, end_date: to }) => `${weekdays.length ? `Setiap ${listed(weekdays.map((d) => WEEKDAY[d - 1]))}, ` : ''}${dateRange(from, to)}`;

/**
 * Sisa cuti seseorang setelah dipotong sekian hari. Yang hak cutinya belum mulai dianggap tidak punya saldo.
 * @returns {{ left: number, short: number, waiting: boolean }} short = hari yang tidak tertutup saldo
 */
export function afterPlan(balance, days, from) {
  const waiting = balance.eligible_from > from;
  const left = waiting ? 0 : Math.max(0, balance.remaining);
  return { left, short: Math.max(0, days - left), waiting };
}
