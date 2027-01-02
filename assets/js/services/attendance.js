import { db, fetchAll, rpc, run } from '../core/api.js';
import { eachDay, monthEnd, monthStart } from '../core/date.js';
import { getPosition } from '../core/geo.js';
import { app, loadDays } from '../core/store.js';
import { listEmployees } from './employees.js';

const COLUMNS = 'id, employee_id, work_date, status, leave_type, request_id, half_day_off, clock_in, clock_out, clock_in_distance, clock_out_distance, is_workday, late_minutes, early_leave_minutes, work_minutes, source, notes, made_by, changed_by';

async function punch(name) {
  const at = app.settings.geofence_enabled ? await getPosition() : null;
  return rpc(name, at ? { p_lat: at.lat, p_lng: at.lng } : {});
}
export const clockIn = () => punch('clock_in');
export const clockOut = () => punch('clock_out');

export const attendanceOf = (employeeId, from, to) => run(db.from('attendance').select(COLUMNS)
  .eq('employee_id', employeeId).gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }));

export const attendanceOn = (date) => fetchAll(() => db.from('attendance').select(COLUMNS).eq('work_date', date).order('id'));

/** Siapa saja yang sudah absen masuk pada rentang itu: [{ employee_id, work_date }] */
export const clockedIn = (from, to) => fetchAll(() => db.from('attendance').select('employee_id, work_date').not('clock_in', 'is', null).gte('work_date', from).lte('work_date', to).order('id'));

export const summary = (from, to) => rpc('attendance_summary', { p_from: from, p_to: to });
export const summaryOf = async (employeeId, from, to) => (await rpc('attendance_summary', { p_from: from, p_to: to, p_employee: employeeId }))[0];
export const dailyStats = (from, to) => rpc('daily_stats', { p_from: from, p_to: to });

export const saveAttendance = (data) => rpc('save_attendance', data);
export const deleteAttendance = (id) => run(db.from('attendance').delete().eq('id', id));
export const missingAttendance = (from, to) => rpc('missing_attendance', { p_from: from, p_to: to });
export const markAbsent = (from, to, employees) => rpc('mark_absent', { p_from: from, p_to: to, p_employees: employees });

/** Catatan harian dan rekap sebulan untuk setiap karyawan */
export async function monthlyAttendance(month) {
  const [from, to] = [monthStart(month), monthEnd(month)];
  const [employees, cells, totals] = await Promise.all([listEmployees({ activeOnly: false }), rpc('attendance_matrix', { p_from: from, p_to: to }), summary(from, to), loadDays(from, to)]);
  const cellsById = new Map(cells.map((c) => [c.employee_id, c.days]));
  const totalsById = new Map(totals.map((t) => [t.employee_id, t]));
  const people = employees.filter((e) => totalsById.has(e.id)).map((e) => ({ ...e, days: cellsById.get(e.id) ?? {}, total: totalsById.get(e.id) }));
  return { month, people, dates: eachDay(from, to) };
}
