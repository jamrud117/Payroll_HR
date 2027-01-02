import { db, fetchAll, rpc, run } from '../core/api.js';

const BASE = 'id, user_id, employee_no, full_name, email, phone, role, is_super, position, employment_type, join_date, contract_end_date, status, resign_date, leave_quota, made_by, changed_by, unit_id:department_id, department:departments(name)';
/** unit_id = unit terbawahnya (divisi, departemen, atau seksi), department = nama unit itu */
const flat = (row) => ({ ...row, department: row.department?.name ?? '' });

let cache = null;
let cachedAt = 0;
export const forgetEmployees = () => { cache = null; };

/** Semua karyawan yang boleh dilihat pemakai ini, urut nama. Disimpan sebentar supaya pindah halaman terasa cepat. */
export async function listEmployees({ activeOnly = true } = {}) {
  if (!cache || Date.now() - cachedAt > 60000) {
    cache = (await fetchAll(() => db.from('employees').select(BASE).order('full_name').order('id'))).map(flat);
    cachedAt = Date.now();
  }
  return activeOnly ? cache.filter((e) => e.status === 'active') : cache;
}

export async function getEmployee(id) {
  const row = await run(db.from('employees').select(`${BASE}, details:employee_details(*), salary:employee_salaries(*)`).eq('id', id).maybeSingle());
  return row && flat(row);
}

/** Data lengkap untuk payroll dan ekspor */
export const listFullEmployees = async () => (await fetchAll(() => db.from('employees')
  .select(`${BASE}, details:employee_details(*), salary:employee_salaries(*)`).order('full_name').order('id'))).map(flat);

/** Unit beserta siapa yang membuat dan mengubahnya. Untuk nama dan susunannya pakai app.units. */
export const listUnits = () => run(db.from('departments').select('*'));

async function write(name, args) {
  const result = await rpc(name, args);
  forgetEmployees();
  return result;
}
export const saveEmployee = (p) => write('save_employee', { p });
export const importEmployees = (rows) => write('import_employees', { p_rows: rows });
export const deleteEmployee = (id) => write('delete_employee', { p_employee: id });
export const issueCodes = (ids) => write('issue_activation_codes', { p_employees: ids });
export const resetAccess = (id) => write('reset_access', { p_employee: id });
/** Pindahkan beberapa karyawan sekaligus ke satu unit */
export const placeEmployees = (unit, ids) => write('place_employees', { p_unit: unit, p_employees: ids });

export const leaveBalances = (year, employeeId = null) => rpc('leave_balances', { p_year: year, p_employee: employeeId });
export const saveQuota = (row) => run(db.from('leave_quotas').upsert(row));

export const updateMyProfile = (p) => rpc('update_my_profile', p);
