// Tiga jenis pengajuan (cuti/izin, lembur, koreksi) disatukan bentuknya supaya bisa tampil dalam satu daftar

import { db, rpc, run } from '../core/api.js';
import { app } from '../core/store.js';
import { clockText, dateRange, dateShort, decimal } from '../core/format.js';
import { STATUS } from '../domain/status.js';

const WHO = 'employee:employees!employee_id(id, full_name, employee_no, role, department:departments(name))';
const COMMON = `id, employee_id, status, reason, decided_by, decided_at, decision_note, created_at, ${WHO}, decider:employees!decided_by(full_name)`;
const SOURCES = {
  leave: { table: 'leave_requests', columns: `${COMMON}, leave_type, start_date, end_date, half_day_off, days, attachment_path, is_advance`, date: 'start_date' },
  overtime: { table: 'overtime_requests', columns: `${COMMON}, work_date, start_time, end_time, break_minutes, hours, day_type, period_id`, date: 'work_date' },
  correction: { table: 'attendance_corrections', columns: `${COMMON}, work_date, clock_in, clock_out`, date: 'work_date' },
};

const ICONS = { cuti: 'palm', sakit: 'heart', izin: 'request', setengah_hari: 'half', dinas: 'briefcase', training: 'school', cuti_pengganti: 'swap', cuti_khusus: 'star' };

function shape(kind, row) {
  const common = { ...row, kind, link: `#/pengajuan/${kind}/${row.id}`, department: row.employee?.department?.name ?? '' };
  if (kind === 'leave') {
    const type = app.leaveTypes.get(row.leave_type);
    return {
      ...common,
      title: row.is_advance ? 'Pinjam Cuti' : type?.name ?? row.leave_type,
      icon: row.is_advance ? 'borrow' : ICONS[type?.attendance_status] ?? 'request',
      tone: STATUS[type?.attendance_status]?.tone ?? 'netral',
      when: dateRange(row.start_date, row.end_date),
      amount: row.half_day_off ? `Tidak masuk ${row.half_day_off}` : `${decimal(row.days)} hari`,
      sortDate: row.start_date,
    };
  }
  if (kind === 'overtime') {
    return {
      ...common,
      title: 'Lembur',
      icon: 'overtime',
      tone: 'netral',
      when: `${dateShort(row.work_date)}, ${clockText(row.start_time)}-${clockText(row.end_time)}`,
      amount: `${decimal(row.hours)} jam`,
      sortDate: row.work_date,
    };
  }
  return {
    ...common,
    title: 'Koreksi Absen',
    icon: 'clock',
    tone: 'netral',
    when: dateShort(row.work_date),
    amount: [row.clock_in && `Masuk ${clockText(row.clock_in)}`, row.clock_out && `Pulang ${clockText(row.clock_out)}`].filter(Boolean).join(', '),
    sortDate: row.work_date,
  };
}

async function gather(build) {
  const kinds = Object.keys(SOURCES);
  const results = await Promise.all(kinds.map((kind) => run(build(db.from(SOURCES[kind].table).select(SOURCES[kind].columns), SOURCES[kind]))));
  return results.flatMap((rows, i) => rows.map((row) => shape(kinds[i], row))).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export const myRequests = () => gather((q) => q.eq('employee_id', app.me.id).order('created_at', { ascending: false }).limit(120));

/** Pengajuan yang menunggu keputusan pemakai ini */
export async function pendingForMe() {
  const rows = await gather((q) => q.eq('status', 'pending').limit(500));
  return rows.filter(canDecide).reverse();
}
export const decidedRequests = () => gather((q) => q.in('status', ['approved', 'rejected']).order('decided_at', { ascending: false }).limit(100))
  .then((rows) => rows.sort((a, b) => (b.decided_at ?? '').localeCompare(a.decided_at ?? '')));

/** Pinjam cuti hanya diputuskan HR */
export const canDecide = (row) => app.me.role === 'admin'
  || (app.me.role === 'manager' && app.settings.manager_can_approve && !row.is_advance && row.employee_id !== app.me.id && row.employee?.role === 'employee');

/** Cuti dan izin yang disetujui pada rentang tanggal, untuk melihat siapa saja yang tidak masuk */
export const awayBetween = async (from, to) => (await run(db.from('leave_requests').select(SOURCES.leave.columns)
  .eq('status', 'approved').lte('start_date', to).gte('end_date', from).order('start_date').limit(200))).map((row) => shape('leave', row));

export async function getRequest(kind, id) {
  const source = SOURCES[kind];
  if (!source) return null;
  const row = await run(db.from(source.table).select(source.columns).eq('id', id).maybeSingle());
  return row && shape(kind, row);
}

export const submitLeave = (args) => rpc('submit_leave', args);
export const submitOvertime = (args) => rpc('submit_overtime', args);
export const submitCorrection = (args) => rpc('submit_correction', args);
export const decide = (kind, id, approve, note = '') => rpc('decide_request', { p_kind: kind, p_id: id, p_approve: approve, p_note: note });
export const cancelRequest = (kind, id) => rpc('cancel_request', { p_kind: kind, p_id: id });

export const listOvertime = (from, to) => run(db.from('overtime_requests').select(SOURCES.overtime.columns)
  .gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }).limit(1000)).then((rows) => rows.map((r) => shape('overtime', r)));
