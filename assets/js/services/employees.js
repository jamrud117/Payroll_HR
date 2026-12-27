import { db, fetchAll, rpc, run } from '../core/api.js';

const BASE = 'id, user_id, employee_no, full_name, email, phone, role, position, employment_type, join_date, contract_end_date, status, resign_date, leave_quota, department:departments(name)';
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

export const listDepartments = () => run(db.from('departments').select('id, name').order('name'));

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

export const leaveBalances = (year, employeeId = null) => rpc('leave_balances', { p_year: year, p_employee: employeeId });
export const saveQuota = (row) => run(db.from('leave_quotas').upsert(row));

export const updateMyProfile = (p) => rpc('update_my_profile', p);
