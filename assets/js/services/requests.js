// Tiga jenis pengajuan (cuti/izin, lembur, koreksi) disatukan bentuknya supaya bisa tampil dalam satu daftar

import { db, rpc, run } from '../core/api.js';
import { app } from '../core/store.js';
import { clockText, dateRange, dateShort, decimal } from '../core/format.js';
import { STATUS } from '../domain/status.js';

const COMMON = 'id, employee_id, status, reason, decided_at, created_at, flow, made_by, employee:employees!employee_id(id, full_name, employee_no, role, unit_id:department_id, department:departments(name))';
const LEAVE = `${COMMON}, leave_type, start_date, end_date, half_day_off, days, attachment_path, is_advance`;
const OVERTIME = `${COMMON}, work_date, start_time, end_time, break_minutes, hours, day_type, period_id`;

export const LEAVE_ICONS = { cuti: 'palm', sakit: 'heart', izin: 'request', setengah_hari: 'half', dinas: 'briefcase', training: 'school', cuti_pengganti: 'swap', cuti_khusus: 'star' };

function shape(row) {
  const common = { ...row, link: `#/pengajuan/${row.kind}/${row.id}`, department: row.employee?.department?.name ?? '' };
  if (row.kind === 'leave') {
    const type = app.leaveTypes.get(row.leave_type);
    return {
      ...common,
      title: row.is_advance ? 'Pinjam Cuti' : type?.name ?? row.leave_type,
      icon: row.is_advance ? 'borrow' : LEAVE_ICONS[type?.attendance_status] ?? 'request',
      tone: STATUS[type?.attendance_status]?.tone ?? 'netral',
      when: dateRange(row.start_date, row.end_date),
      amount: row.half_day_off ? `Tidak masuk ${row.half_day_off}` : `${decimal(row.days)} hari`,
      sortDate: row.start_date,
    };
  }
  if (row.kind === 'overtime') {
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

const feed = async (scope) => (await rpc('request_feed', { p_scope: scope })).map(shape);

export const myRequests = () => feed('mine');
/** Giliran saya memutuskan, yang paling lama menunggu di atas */
export const requestsForMe = async () => (await feed('todo')).reverse();
/** Menunggu keputusan orang lain */
export const requestsElsewhere = async () => (await feed('watch')).reverse();
export const decidedRequests = () => feed('done');

/** Cuti dan izin yang disetujui pada rentang tanggal, untuk melihat siapa saja yang tidak masuk */
export const awayBetween = async (from, to) => (await run(db.from('leave_requests').select(LEAVE)
  .eq('status', 'approved').lte('start_date', to).gte('end_date', from).order('start_date').limit(200))).map((row) => shape({ ...row, kind: 'leave' }));

export async function openRequest(kind, id) {
  const row = await rpc('open_request', { p_kind: kind, p_id: id });
  return row && shape(row);
}

export const submitLeave = (args) => rpc('submit_leave', args);
export const submitOvertime = (args) => rpc('submit_overtime', args);
export const submitCorrection = (args) => rpc('submit_correction', args);
export const decide = (kind, id, approve, note = '') => rpc('decide_request', { p_kind: kind, p_id: id, p_approve: approve, p_note: note });
export const cancelRequest = (kind, id) => rpc('cancel_request', { p_kind: kind, p_id: id });

export const listOvertime = (from, to) => run(db.from('overtime_requests').select(OVERTIME)
  .gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }).limit(1000)).then((rows) => rows.map((r) => shape({ ...r, kind: 'overtime' })));
