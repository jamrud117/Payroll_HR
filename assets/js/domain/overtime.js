// Upah lembur. Dasar: upah sejam = upah sebulan / 173.
//   Hari kerja : jam pertama x1,5 dan jam berikutnya x2 (UU 27/2026 Pasal 116).
//   Hari libur : pilihan "flat" = semua jam x2, atau "tiered" = berjenjang x2, x3, x4 (Pasal 125).

export function hourlyWage(salary, policy) {
  const base = salary.basic_salary + (policy.overtime_base === 'basic_fixed' ? salary.position_allowance : 0);
  return base / (policy.overtime_divisor || 173);
}

/**
 * Nilai lembur satu pengajuan, dalam rupiah (belum dibulatkan).
 * Jam libur sampai batas sehari masuk "Holiday Work", selebihnya "Holiday OT".
 */
export function overtimeValue(hours, dayType, hourly, policy, daysPerWeek = 5) {
  if (dayType !== 'holiday') {
    const factor = Math.min(hours, 1) * 1.5 + Math.max(0, hours - 1) * 2;
    return { overtime: hourly * factor, holidayWork: 0, holidayOT: 0 };
  }
  const normal = daysPerWeek >= 6 ? 7 : 8;
  const extra = Math.max(0, hours - normal);
  const extraFactor = policy.overtime_holiday === 'tiered' ? Math.min(extra, 1) * 3 + Math.max(0, extra - 1) * 4 : extra * 2;
  return { overtime: 0, holidayWork: hourly * Math.min(hours, normal) * 2, holidayOT: hourly * extraFactor };
}

/** Uang makan lembur: sekian rupiah untuk setiap akumulasi N jam dalam satu periode */
export function overtimeMeal(totalHours, policy) {
  const step = Number(policy.overtime_meal_hours) || 0;
  return step > 0 ? Math.floor(totalHours / step + 1e-9) * (Number(policy.overtime_meal_amount) || 0) : 0;
}

export function summarizeOvertime(records, salary, policy, daysPerWeek) {
  const hourly = hourlyWage(salary, policy);
  const total = { hourly, overtime: 0, holidayWork: 0, holidayOT: 0, weekdayHours: 0, holidayHours: 0 };
  for (const record of records) {
    const hours = Number(record.hours);
    const value = overtimeValue(hours, record.day_type, hourly, policy, daysPerWeek);
    total.overtime += value.overtime;
    total.holidayWork += value.holidayWork;
    total.holidayOT += value.holidayOT;
    total[record.day_type === 'holiday' ? 'holidayHours' : 'weekdayHours'] += hours;
  }
  total.meal = overtimeMeal(total.weekdayHours + total.holidayHours, policy);
  return total;
}
