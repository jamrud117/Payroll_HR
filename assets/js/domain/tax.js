// PPh Pasal 21 pegawai tetap. Angka dan tabelnya dibaca dari kebijakan pajak yang dipilih (lihat rules.js).
//   Januari-November : tarif efektif rata-rata (TER) x penghasilan bruto sebulan.
//   Desember atau bulan terakhir bekerja : tarif Pasal 17 setahun dikurangi pajak yang sudah dipotong.

const CATEGORY = { 'TK/0': 'A', 'TK/1': 'A', 'K/0': 'A', 'TK/2': 'B', 'TK/3': 'B', 'K/1': 'B', 'K/2': 'B', 'K/3': 'C' };

/** Penghasilan Tidak Kena Pajak setahun menurut status: K/2 = diri sendiri + kawin + 2 tanggungan */
export const ptkpAmount = (status, { self, married, dependent }) => self + (status.startsWith('K/') ? married : 0) + Number(status.at(-1)) * dependent;

export function monthlyTax(gross, status, policy) {
  const category = CATEGORY[status] ?? 'A';
  const rate = policy.ter[category].find(([limit]) => limit == null || gross <= limit)[1];
  return { method: 'ter', category, rate, gross, tax: Math.floor(gross * rate / 100) };
}

export function progressiveTax(taxable, brackets) {
  let tax = 0;
  let floor = 0;
  for (const [limit, rate] of brackets) {
    if (taxable <= floor) break;
    tax += (Math.min(taxable, limit ?? Infinity) - floor) * rate / 100;
    floor = limit;
  }
  return Math.round(tax);
}

/**
 * Perhitungan masa pajak terakhir.
 * @param year { gross, pension, months, withheld } akumulasi setahun termasuk bulan ini,
 *             kecuali withheld yang hanya berisi pajak bulan-bulan sebelumnya.
 */
export function finalTax(year, status, policy) {
  const { rate, cap } = policy.occupational;
  const occupational = Math.min(year.gross * rate / 100, cap * year.months);
  const net = year.gross - occupational - year.pension;
  const ptkp = ptkpAmount(status, policy.ptkp);
  const taxable = Math.max(0, Math.floor((net - ptkp) / 1000) * 1000);
  const annual = progressiveTax(taxable, policy.brackets);
  return { method: 'tahunan', ...year, occupational, net, ptkp, taxable, annual, tax: annual - year.withheld };
}

/** Tunjangan pajak (gross up): cari tunjangan yang besarnya sama dengan pajak setelah tunjangan itu ikut dihitung */
export function grossUp(gross, compute) {
  let allowance = Math.max(0, compute(gross).tax);
  for (let i = 0; i < 60; i++) {
    const next = Math.max(0, compute(gross + allowance).tax);
    if (Math.abs(next - allowance) <= 1) return next;
    allowance = next > allowance ? next : Math.round((next + allowance) / 2);
  }
  return allowance;
}
