// Struktur organisasi: divisi berisi departemen, departemen berisi seksi. Karyawan ditempatkan di satu unit.

export const LEVELS = { 1: 'Divisi', 2: 'Departemen', 3: 'Seksi' };

/**
 * Susun daftar unit dari database menjadi Map berurutan pohon: setiap induk langsung diikuti isinya.
 * ids = unit itu dan semua induknya, names = nama dari divisi sampai unit itu.
 */
export function buildUnits(rows) {
  const tree = new Map();
  const walk = (parent, above) => {
    for (const u of rows.filter((r) => (r.parent_id ?? null) === parent)) {
      const unit = { ...u, depth: above ? above.depth + 1 : 0, ids: [u.id, ...(above?.ids ?? [])], names: [...(above?.names ?? []), u.name] };
      tree.set(u.id, unit);
      walk(u.id, unit);
    }
  };
  walk(null, null);
  return tree;
}

/** Nama unit di satu tingkat untuk karyawan yang ditempatkan di unit ini, misalnya departemennya */
export const nameAt = (units, id, level) => units.get(id)?.ids.map((x) => units.get(x)).find((u) => u.level === level)?.name ?? '';

/** Unit-unit pilihan tanpa yang sudah tercakup induknya: SCF dan Molded cukup ditulis SCF */
export const topUnits = (units, ids) => [...units.values()].filter((u) => ids.has(u.id) && !u.ids.slice(1).some((x) => ids.has(x)));
