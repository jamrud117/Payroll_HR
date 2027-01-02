// Aturan gaji dari database. Setiap baris berlaku sejak bulannya sampai ada baris yang lebih baru.

import { db, run } from '../core/api.js';
import { onChange } from '../core/live.js';
import { completeRules } from '../domain/rules.js';

let cache = null;
const forget = () => { cache = null; };
onChange(['payroll_rules'], forget);

/** Semua masa berlaku, terlama dulu: [{ start_month, rules, made_by, changed_by }] */
export function listRules({ fresh = false } = {}) {
  if (fresh) forget();
  cache ??= run(db.from('payroll_rules').select('*').order('start_month'))
    .then((rows) => rows.map((row) => ({ ...row, rules: completeRules(row.rules) })))
    .catch((error) => {
      forget();
      throw error;
    });
  return cache;
}

/** Masa berlaku yang dipakai pada suatu tanggal. Tanggal sebelum aturan pertama memakai aturan pertama. */
export const rulesAt = (versions, date) => versions.findLast((v) => v.start_month <= date) ?? versions[0];
export const rulesFor = async (date, options) => rulesAt(await listRules(options), date).rules;

export async function saveRules(month, rules) {
  await run(db.from('payroll_rules').upsert({ start_month: `${month.slice(0, 7)}-01`, rules }));
  forget();
}
export async function deleteRules(month) {
  await run(db.from('payroll_rules').delete().eq('start_month', month));
  forget();
}
