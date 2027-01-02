import { db, rpc, run } from '../core/api.js';
import { loadApp } from '../core/store.js';
import { forgetEmployees } from './employees.js';

/** Setelah pengaturan berubah, data bersama dimuat ulang supaya seluruh aplikasi langsung mengikuti */
async function change(query) {
  const result = await run(query);
  await loadApp();
  return result;
}

export const saveSettings = (changes) => change(db.from('company_settings').update(changes).eq('id', 1));

export async function saveSchedule(schedule) {
  await rpc('save_schedule', { p: schedule });
  await loadApp();
}
export async function deleteSchedule(id) {
  await rpc('delete_schedule', { p_schedule: id });
  await loadApp();
}

export const saveLeaveType = (row) => change(db.from('leave_types').upsert(row));
export const deleteLeaveType = (code) => change(db.from('leave_types').delete().eq('code', code));

export const listHolidays = (year) => run(db.from('holidays').select('*').gte('holiday_date', `${year}-01-01`).lte('holiday_date', `${year}-12-31`).order('holiday_date'));
export const saveHoliday = (row) => change(db.from('holidays').upsert(row));
/** Atur beberapa cuti bersama sekaligus */
export const setHolidayRule = (dates, { is_off, uses_quota }) => change(db.from('holidays').update({ is_off, uses_quota }).in('holiday_date', dates));
export const deleteHoliday = (date) => change(db.from('holidays').delete().eq('holiday_date', date));

/** Simpan satu unit { id?, name, level, parent_id } dan kembalikan idnya */
export async function saveUnit({ id, ...unit }) {
  const query = id ? db.from('departments').update(unit).eq('id', id) : db.from('departments').insert(unit);
  forgetEmployees();
  return (await change(query.select('id').single())).id;
}
export const deleteUnit = (id) => change(db.from('departments').delete().eq('id', id));

/** Pengaturan libur per unit atau perorangan pada satu tahun, yang terdekat lebih dulu */
export const listDayPlans = (year) => run(db.from('day_plans').select('*').gte('end_date', `${year}-01-01`).lte('start_date', `${year}-12-31`).order('start_date').order('created_at'));
export const getDayPlan = (id) => run(db.from('day_plans').select('*').eq('id', id).maybeSingle());
export async function saveDayPlan(plan) {
  const id = await rpc('save_day_plan', { p: plan });
  await loadApp();
  return id;
}
export async function deleteDayPlan(id, notify) {
  await rpc('delete_day_plan', { p_plan: id, p_notify: notify });
  await loadApp();
}

/** Jumlah baris tiap tabel, urut sesuai daftarnya */
export const countRows = (tables) => Promise.all(tables.map(async (table) => (await db.from(table).select('*', { count: 'exact', head: true })).count ?? 0));

/** Riwayat perubahan, terbaru dulu. Mengambil satu baris lebih untuk tahu apakah masih ada halaman berikutnya. */
export async function auditPage({ entity, search, page, size = 40 }) {
  let query = db.from('audit_logs').select('*').order('id', { ascending: false }).range((page - 1) * size, page * size);
  if (entity) query = query.eq('entity', entity);
  if (search) query = query.or(`label.ilike."%${search.replace(/["\\%]/g, '')}%",actor_name.ilike."%${search.replace(/["\\%]/g, '')}%"`);
  const rows = await run(query);
  return { rows: rows.slice(0, size), more: rows.length > size };
}
