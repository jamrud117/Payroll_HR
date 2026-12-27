// Data bersama seluruh halaman: siapa yang masuk, pengaturan, jenis cuti, dan kalender libur

import { rpc } from './api.js';
import { syncClock } from './clock.js';
import { shiftMonths, weekday } from './date.js';
import { buildDays } from '../domain/workday.js';

export const app = {
  me: null,
  settings: null,
  schedules: [],
  leaveTypes: new Map(),
  holidays: new Map(),
  unread: 0,
  pending: 0,
  unreadPosts: 0,
  pendingPosts: 0,
  version: 0,
};

const listeners = new Set();
export const onAppChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));

export async function loadApp() {
  const data = await rpc('bootstrap');
  syncClock(data.server_time, data.settings.timezone);
  Object.assign(app, {
    me: data.me,
    settings: data.settings,
    // hours = isi jadwal apa adanya, days = hasil rangkaiannya untuk digambar dan dihitung
    schedules: data.schedules.map((s) => ({ ...s, hours: s.days, days: buildDays(s) })),
    leaveTypes: new Map(data.leave_types.map((t) => [t.code, t])),
    holidays: new Map(data.holidays.map((h) => [h.holiday_date, h])),
    unread: data.unread,
    pending: data.pending,
    unreadPosts: data.unread_posts ?? 0,
    pendingPosts: data.pending_posts ?? 0,
    version: data.schema_version ?? 1,
  });
  listeners.forEach((fn) => fn());
}

export function clearApp() {
  app.me = null;
}

export const isAdmin = () => app.me?.role === 'admin';
export const isApprover = () => isAdmin() || app.me?.role === 'manager';

/** Libur pada tanggal itu. Cuti bersama yang tetap masuk bukan libur. */
export function holidayOn(date) {
  const holiday = app.holidays.get(date);
  return holiday?.is_off ? holiday : undefined;
}

/** Jadwal yang berlaku pada suatu tanggal. Server mengurutkannya: jadwal khusus dulu, lalu jadwal biasa terbaru. */
export const scheduleOn = (date) => app.schedules.find((s) => s.start_date <= date && (!s.end_date || s.end_date >= date)) ?? app.schedules.at(-1);

/** Jam kerja pada suatu tanggal. Untuk hari libur dipakai jam hari kerja pertama di jadwal itu. */
export function dayOn(date) {
  const { days } = scheduleOn(date);
  return days[weekday(date)] ?? Object.values(days)[0];
}
export const isWorkday = (date) => weekday(date) in scheduleOn(date).days && !holidayOn(date);
/** Tanggal hak cuti tahunan terbit. Sebelum itu cuti hanya bisa dipinjam. */
export const leaveStart = (joinDate) => shiftMonths(joinDate, app.settings.leave_min_service_months);

export const daysPerWeek = (date) => Object.keys(scheduleOn(date).days).length;
