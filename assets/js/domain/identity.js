// Tanda tangan dari database: { id, name, title, at }. Dipakai di layar, cetakan, dan berkas Excel.

import { dateTime } from '../core/format.js';

/** 'Sari, HR' */
export const signer = (by) => (by ? [by.name, by.title].filter(Boolean).join(', ') : 'Sistem');

/** 'Sari, HR, 27 Des 2026, 15.11' */
export const signed = (by) => (by?.at ? `${signer(by)}, ${dateTime(by.at)}` : signer(by));

/** 'Budi (Atasan Exim) atau Sari (HR)'. Pada tahap yang semuanya harus setuju, 'atau' menjadi 'dan'. */
export function people(list, mode) {
  const names = list.map((p) => `${p.name} (${p.title})`);
  const last = names.pop();
  return names.length ? `${names.join(', ')} ${mode === 'all' ? 'dan' : 'atau'} ${last}` : last ?? '';
}

/** Siapa yang sedang ditunggu satu pengajuan atau tulisan */
export const awaited = ({ waiting, flow }) => people(waiting, flow.steps.find((s) => s.status === 'pending')?.mode);

/** Keputusan terakhir pada alur persetujuan satu pengajuan atau tulisan */
export const lastDecision = (flow) => flow?.steps?.flatMap((s) => s.decisions).at(-1);
