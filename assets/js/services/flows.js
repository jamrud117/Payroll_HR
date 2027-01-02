// Template persetujuan: siapa yang menyetujui pengajuan apa. Hanya Super Admin yang bisa mengubahnya.

import { db, rpc, run } from '../core/api.js';
import { app } from '../core/store.js';
import { LEVELS } from '../domain/units.js';
import { listEmployees } from './employees.js';

export const listFlows = () => run(db.from('approval_flows').select('*').order('built_in', { ascending: false }).order('name'));
export const saveFlow = (flow) => rpc('save_flow', { p: flow });
export const deleteFlow = (id) => rpc('delete_flow', { p_flow: id });
/** Alur yang akan dipakai bila karyawan ini mengajukan jenis itu, lengkap dengan nama orangnya */
export const previewFlow = (employee, kind) => rpc('preview_flow', { p_employee: employee, p_kind: kind });

/** Jenis yang bisa diatur alurnya: [kode, nama] */
export const flowKinds = () => [...[...app.leaveTypes.values()].map((t) => [t.code, t.name]), ['lembur', 'Lembur'], ['koreksi', 'Koreksi Absen'], ['pinjam_cuti', 'Pinjam Cuti'], ['informasi', 'Tulisan Informasi']];

export const ROLE_TARGETS = { employee: 'Karyawan', manager: 'Atasan', admin: 'HR' };
/** Atasan Langsung = yang terdekat: seksi, lalu departemen, lalu divisi. Atasan per tingkat hanya ditawarkan bila unitnya ada. */
export const approverChoices = () => [
  { type: 'manager', label: 'Atasan Langsung' },
  ...[3, 2, 1].filter((level) => [...app.units.values()].some((u) => u.level === level)).map((level) => ({ type: 'manager', level, label: `Atasan ${LEVELS[level]}` })),
  { type: 'hr', label: 'HR' }, { type: 'super', label: 'Super Admin' },
];
export const isApprover = (a, { type, level }) => a.type === type && a.level === level;
const approverName = (a, nameOf) => (a.type === 'person' ? nameOf.get(a.id) ?? 'karyawan yang sudah keluar' : a.level ? `Atasan ${LEVELS[a.level]}` : { manager: 'Atasan Langsung', hr: 'HR', super: 'Super Admin' }[a.type]);

// Isi template dalam kalimat. nameOf = Map id ke nama dari flowDirectory().
/** 'Atasan Langsung atau HR, lalu Budi Santoso' */
export const stepsText = (steps, nameOf) => steps.map((s) => s.approvers.map((a) => approverName(a, nameOf)).join(s.mode === 'all' ? ' dan ' : ' atau ')).join(', lalu ');
export const targetText = ({ scope, targets }, nameOf) => (scope === 'all' ? 'semua karyawan' : targets.map((t) => nameOf.get(t) ?? 'yang sudah dihapus').join(', '));
export const kindText = (kinds) => (kinds.length ? flowKinds().filter(([code]) => kinds.includes(code)).map(([, name]) => name).join(', ') : 'Semua izin, cuti, lembur, dan koreksi');

/** Nama unit dan karyawan untuk menuliskan isi template */
export async function flowDirectory() {
  const employees = await listEmployees();
  return { employees, nameOf: new Map([...[...app.units.values()].map((u) => [u.id, u.name]), ...employees.map((e) => [e.id, e.full_name]), ...Object.entries(ROLE_TARGETS)]) };
}
