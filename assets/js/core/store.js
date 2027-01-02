// Data bersama seluruh halaman: siapa yang masuk, pengaturan, struktur organisasi, jenis cuti, dan kalender libur

import { rpc, savedUser, storage } from './api.js';
import { clockOffset, syncClock } from './clock.js';
import { shiftMonths, weekday } from './date.js';
import { buildUnits } from '../domain/units.js';
import { buildDays } from '../domain/workday.js';

/** Versi database yang dibutuhkan aplikasi ini. Naikkan bersama app.meta di setup.sql. */
export const SCHEMA_VERSION = 3;

export const app = {
  me: null,
  settings: null,
  schedules: [],
  leaveTypes: new Map(),
  holidays: new Map(),
  units: new Map(),
  /** Hari khusus hasil pengaturan libur: 'id karyawan tanggal' ke { effect, name } */
  days: new Map(),
  unread: 0,
  pending: 0,
  unreadPosts: 0,
  pendingPosts: 0,
  unreadFeedback: 0,
  approver: false,
  version: 0,
  /** Naik setiap kali isi di atas berubah, supaya halaman tahu kapan harus digambar ulang */
  stamp: 0,
};

const listeners = new Set();
export const onAppChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));

const SAVED = 'peoplehub-data';
const COUNTS = new Set(['unread', 'pending', 'unread_posts', 'pending_posts', 'unread_feedback']);
let latest = {};

/** Ambil data bersama yang terbaru. Hasilnya true bila ada yang berubah selain angka di lencana menu. */
export async function loadApp() {
  const { server_time: serverTime, ...data } = await rpc('bootstrap');
  const offset = clockOffset(serverTime);
  try {
    storage.setItem(SAVED, JSON.stringify({ offset, data }));
  } catch { /* penyimpanan perangkat penuh: lain kali dibuka tanpa data kunjungan sebelumnya */ }
  return apply(data, offset);
}

/** Pakai data kunjungan sebelumnya supaya aplikasi langsung tampil. Yang terbaru menyusul lewat loadApp. */
export function restoreApp() {
  try {
    const { offset, data } = JSON.parse(storage.getItem(SAVED));
    if (data.me.user_id !== savedUser()) return false;
    apply(data, offset);
    return app.version >= SCHEMA_VERSION;
  } catch {
    return false; // belum pernah dibuka di perangkat ini
  }
}

function apply(data, offset) {
  app.version = data.schema_version;
  if (app.version < SCHEMA_VERSION) return false; // databasenya belum diperbarui; layar masuk yang menjelaskan
  const before = latest;
  latest = { all: JSON.stringify(data), core: JSON.stringify(data, (key, value) => (COUNTS.has(key) ? undefined : value)) };
  syncClock(offset, data.settings.timezone);
  Object.assign(app, {
    me: { ...data.me, unit_id: data.me.department_id },
    settings: data.settings,
    // hours = isi jadwal apa adanya, days = hasil rangkaiannya untuk digambar dan dihitung
    schedules: data.schedules.map((s) => ({ ...s, hours: s.days, days: buildDays(s) })),
    leaveTypes: new Map(data.leave_types.map((t) => [t.code, t])),
    holidays: new Map(data.holidays.map((h) => [h.holiday_date, h])),
    units: buildUnits(data.units),
    days: new Map([...[...app.days].filter(([key]) => !key.startsWith(data.me.id)), ...data.days.map((d) => [`${data.me.id} ${d.day}`, d])]),
    unread: data.unread,
    pending: data.pending,
    unreadPosts: data.unread_posts,
    pendingPosts: data.pending_posts,
    unreadFeedback: data.unread_feedback,
    approver: data.approver,
    stamp: app.stamp + (latest.all !== before.all),
  });
  listeners.forEach((fn) => fn());
  return latest.core !== before.core;
}

/** Saat keluar: tidak ada data orang ini yang tertinggal di perangkat */
export function clearApp() {
  app.me = null;
  app.days = new Map();
  latest = {};
  storage.removeItem(SAVED);
}

export const isAdmin = () => app.me?.role === 'admin';
export const isSuper = () => isAdmin() && app.me.is_super;
/** HR dan atasan, yang melihat kehadiran orang lain */
export const isLead = () => isAdmin() || app.me?.role === 'manager';
/** Boleh membuka halaman atau menu ini? 'penyetuju' = siapa pun yang disebut di template persetujuan. */
export const allowed = ({ roles }) => !roles || roles.includes(app.me.role) || (roles.includes('penyetuju') && app.approver);

/** Hari khusus semua karyawan (HR) atau tim (atasan). Dipanggil halaman yang menampilkan hari kerja orang lain. */
export async function loadDays(from, to) {
  const rows = await rpc('special_days', { p_from: from, p_to: to });
  const inRange = () => [...app.days].filter(([key]) => key.slice(-10) >= from && key.slice(-10) <= to);
  const before = JSON.stringify(inRange());
  for (const [key] of inRange()) app.days.delete(key);
  for (const d of rows) app.days.set(`${d.employee_id} ${d.day}`, d);
  if (JSON.stringify(inRange()) !== before) app.stamp += 1;
}

/** Karyawan ini ada di unit itu atau di unit mana pun di dalamnya? Tanpa unit berarti semua. */
export const inUnit = ({ unit_id: placed }, unit) => !unit || (app.units.get(placed)?.ids.includes(unit) ?? false);

// Kalender memakai pengaturan libur milik karyawannya. Bawaannya pemakai sendiri; null berarti kalender perusahaan.
/** Pengaturan libur yang mengenai orang ini pada tanggal itu: { effect, name } */
export const specialOn = (date, employee = app.me?.id) => app.days.get(`${employee} ${date}`);
/** Libur pada tanggal itu. Cuti bersama yang tetap masuk bukan libur. */
export function holidayOn(date, employee = app.me?.id) {
  const special = specialOn(date, employee);
  if (special) return special.effect === 'masuk' ? undefined : special;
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
export const isWorkday = (date, employee = app.me?.id) => specialOn(date, employee)?.effect === 'masuk'
  || (weekday(date) in scheduleOn(date).days && !holidayOn(date, employee));
/** Tanggal hak cuti tahunan terbit. Sebelum itu cuti hanya bisa dipinjam. */
export const leaveStart = (joinDate) => shiftMonths(joinDate, app.settings.leave_min_service_months);

export const daysPerWeek = (date) => Object.keys(scheduleOn(date).days).length;
