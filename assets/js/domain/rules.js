// Aturan penggajian: angka resmi pemerintah, dasar hukumnya, dan kebijakan pajak yang bisa dipilih.
// Aturan yang dipakai perusahaan disimpan di tabel payroll_rules, satu baris untuk tiap bulan mulai berlaku.
// Isinya selalu lengkap. Kunci yang belum ada di database diisi angka resmi di sini.

/** Tabel tarif efektif bulanan PP 58/2023: [batas atas penghasilan bruto sebulan, tarif %]. null = tanpa batas. */
const TER_2024 = {
  A: [[5400000, 0], [5650000, 0.25], [5950000, 0.5], [6300000, 0.75], [6750000, 1], [7500000, 1.25], [8550000, 1.5], [9650000, 1.75],
    [10050000, 2], [10350000, 2.25], [10700000, 2.5], [11050000, 3], [11600000, 3.5], [12500000, 4], [13750000, 5], [15100000, 6],
    [16950000, 7], [19750000, 8], [24150000, 9], [26450000, 10], [28000000, 11], [30050000, 12], [32400000, 13], [35400000, 14],
    [39100000, 15], [43850000, 16], [47800000, 17], [51400000, 18], [56300000, 19], [62200000, 20], [68600000, 21], [77500000, 22],
    [89000000, 23], [103000000, 24], [125000000, 25], [157000000, 26], [206000000, 27], [337000000, 28], [454000000, 29],
    [550000000, 30], [695000000, 31], [910000000, 32], [1400000000, 33], [null, 34]],
  B: [[6200000, 0], [6500000, 0.25], [6850000, 0.5], [7300000, 0.75], [9200000, 1], [10750000, 1.5], [11250000, 2], [11600000, 2.5],
    [12600000, 3], [13600000, 4], [14950000, 5], [16400000, 6], [18450000, 7], [21850000, 8], [26000000, 9], [27700000, 10],
    [29350000, 11], [31450000, 12], [33950000, 13], [37100000, 14], [41100000, 15], [45800000, 16], [49500000, 17], [53800000, 18],
    [58500000, 19], [64000000, 20], [71000000, 21], [80000000, 22], [93000000, 23], [109000000, 24], [129000000, 25],
    [163000000, 26], [211000000, 27], [374000000, 28], [459000000, 29], [555000000, 30], [704000000, 31], [957000000, 32],
    [1405000000, 33], [null, 34]],
  C: [[6600000, 0], [6950000, 0.25], [7350000, 0.5], [7800000, 0.75], [8850000, 1], [9800000, 1.25], [10950000, 1.5], [11200000, 1.75],
    [12050000, 2], [12950000, 3], [14150000, 4], [15550000, 5], [17050000, 6], [19500000, 7], [22700000, 8], [26600000, 9],
    [28100000, 10], [30100000, 11], [32600000, 12], [35400000, 13], [38900000, 14], [43000000, 15], [47400000, 16], [51200000, 17],
    [55800000, 18], [60400000, 19], [66700000, 20], [74500000, 21], [83200000, 22], [95600000, 23], [110000000, 24],
    [134000000, 25], [169000000, 26], [221000000, 27], [390000000, 28], [463000000, 29], [561000000, 30], [709000000, 31],
    [965000000, 32], [1419000000, 33], [null, 34]],
};

/**
 * Kebijakan PPh Pasal 21. Kebijakan buatan sendiri disimpan di rules.tax.custom dengan bentuk yang sama.
 * dtp = pajak ditanggung pemerintah untuk penghasilan bruto sebulan sampai sekian rupiah; 0 berarti tidak ada.
 */
export const TAX_POLICIES = [
  {
    id: 'pmk168',
    name: 'PP 58/2023 Dan PMK 168/2023',
    age: 'Lama',
    status: 'Masih Berlaku',
    law: 'UU 7/2021, PMK 101/2016, PP 58/2023, PMK 168/2023',
    note: 'Pajak dipotong dari gaji. Januari sampai November memakai tarif efektif rata-rata, Desember dihitung ulang setahun.',
    ptkp: { self: 54000000, married: 4500000, dependent: 4500000 },
    brackets: [[60000000, 5], [250000000, 15], [500000000, 25], [5000000000, 30], [null, 35]],
    occupational: { rate: 5, cap: 500000 },
    ter: TER_2024,
    dtp: 0,
  },
  {
    id: 'dtp2027',
    name: 'PPh 21 Ditanggung Pemerintah 2027',
    age: 'Baru',
    status: 'Menunggu PMK Terbit',
    pending: true,
    law: 'Rencana stimulus 2027, Kemenko Perekonomian 18 Desember 2026',
    note: 'Pajak pegawai semua sektor dengan bruto sampai Rp10 juta sebulan dibayar pemerintah, Januari sampai Desember 2027. Pajaknya tetap dihitung, lalu dikembalikan di slip yang sama.',
    ptkp: { self: 54000000, married: 4500000, dependent: 4500000 },
    brackets: [[60000000, 5], [250000000, 15], [500000000, 25], [5000000000, 30], [null, 35]],
    occupational: { rate: 5, cap: 500000 },
    ter: TER_2024,
    dtp: 10000000,
  },
];

const income = (key, label, note, more) => ({ key, label, note, group: 'income', active: true, tax: true, ...more });
const deduction = (key, label, note, more) => ({ key, label, note, group: 'deduction', active: true, ...more });

/**
 * Komponen slip, urut seperti tampil di slip. method:
 *   monthly  tetap sebulan          daily   nilai x hari masuk        premium  tetap sebulan, hangus bila ada alfa atau telat
 *   formula  rumus sendiri          manual  diisi HR tiap bulan       system   dihitung dari lembur, BPJS, pajak, dan absensi
 * source = kolom di data gaji karyawan. fixed = tunjangan tetap: ikut dasar lembur, BPJS, THR, dan potongan harian.
 */
const COMPONENTS = [
  income('basicSalary', 'Basic Salary', 'Gaji Pokok', { method: 'monthly', source: 'basic_salary', fixed: true }),
  income('positionAllowance', 'Position Allow.', 'Tunjangan Jabatan', { method: 'monthly', source: 'position_allowance', fixed: true }),
  income('performance', 'Performance', 'Tunjangan Performa', { method: 'monthly', source: 'performance' }),
  income('housing', 'Housing', 'Tunjangan Perumahan', { method: 'monthly', source: 'housing', fixed: true }),
  income('meal', 'Meal Allow.', 'Uang Makan', { method: 'daily', source: 'meal', days: ['hadir', 'setengah_hari', 'dinas', 'training'] }),
  income('attendance', 'Attendance', 'Premi Kehadiran', { method: 'premium', source: 'attendance_premium', void_absent: true, void_late: false }),
  income('service', 'Service Allow.', 'Tunjangan Service', { method: 'monthly', source: 'service' }),
  income('overtime', 'Overtime', 'Lembur Hari Kerja', { method: 'system' }),
  income('holidayWork', 'Holiday Work', 'Lembur Hari Libur', { method: 'system' }),
  income('holidayOT', 'Holiday OT', 'Lembur Hari Libur Di Atas Jam Normal', { method: 'system' }),
  income('otMeal', 'OT Meal', 'Uang Makan Lembur', { method: 'system' }),
  income('lateComing', 'Late Coming', '', { method: 'manual' }),
  income('bizTrip', 'Biz Trip', 'Perjalanan Dinas', { method: 'manual' }),
  income('incentive', 'Incentive', 'Insentif', { method: 'manual' }),
  income('bonus', 'Bonus', '', { method: 'manual' }),
  income('thr', 'THR', 'Tunjangan Hari Raya', { method: 'manual' }),
  income('reimbursement', 'Reimbursement', 'Penggantian Biaya', { method: 'manual', tax: false }),
  income('adjustment', 'Adjustment', 'Penyesuaian', { method: 'manual', signed: true }),
  income('emben', 'EMBEN', '', { method: 'manual' }),
  income('taxAllowance', 'Tax Allowance', 'Tunjangan PPh 21 Dari Perusahaan', { method: 'system' }),
  income('taxGovernment', 'PPh 21 DTP', 'PPh 21 Ditanggung Pemerintah', { method: 'system', tax: false }),
  deduction('bpjsHealth', 'BPJS Health', 'BPJS Kesehatan', { method: 'system' }),
  deduction('bpjsJht', 'BPJS JHT', 'Jaminan Hari Tua', { method: 'system' }),
  deduction('bpjsJp', 'BPJS JP', 'Jaminan Pensiun', { method: 'system' }),
  deduction('pph21', 'Income Tax (PPh21)', 'Pajak Penghasilan', { method: 'system', signed: true }),
  deduction('absenceDed', 'Absence Deduction', 'Alfa Dan Izin Tidak Dibayar', { method: 'system', wage: true }),
  deduction('lateDed', 'Late Deduction', 'Potongan Telat', { method: 'system', wage: true }),
  deduction('attendanceDed', 'Attendance Ded.', 'Potongan Kehadiran Lain', { method: 'manual', wage: true }),
  deduction('otherDed', 'Other', 'Potongan Lain', { method: 'manual' }),
];

/** Angka resmi per Januari 2027 */
export const OFFICIAL = {
  cutoff_day: 0,
  components: COMPONENTS,
  wage: { minimum: 3181908, label: 'UMK Kabupaten Cirebon 2027', basic_share: 75, deduction_cap: 50 },
  overtime: {
    base: 'fixed', divisor: 173, floor: 75,
    workday: [[1, 1.5], [null, 2]],
    holiday5: [[8, 2], [1, 3], [null, 4]],
    holiday6: [[7, 2], [1, 3], [null, 4]],
    holiday6_short: [[5, 2], [1, 3], [null, 4]],
    step: 0, max_day: 4, max_week: 18, limit: 'warn',
    meal_amount: 15000, meal_hours: 2,
  },
  attendance: { absence: true, divisor: 0, late: 'none', late_amount: 0 },
  bpjs: { health: 1, health_company: 4, health_cap: 12000000, health_floor: true, jht: 2, jht_company: 3.7, jp: 1, jp_company: 2, jp_cap: 11086300, jkk_company: 0.24, jkm_company: 0.3 },
  thr: { from_months: 1, full_months: 12 },
  tax: { method: 'auto', bearer: 'employee', policy: 'pmk168', custom: [] },
  slip: { calendar: true, employer: true, note: '' },
};

/** Dasar hukum tiap angka, tampil di Pengaturan, Penggajian */
export const LAW = {
  'wage.minimum': 'Keputusan Gubernur Jawa Barat 561/Kep.740-Kesra/2026',
  'wage.basic_share': 'UU 27/2026 Pasal 150',
  'wage.deduction_cap': 'PP 36/2021 Pasal 65',
  'overtime.base': 'UU 27/2026 Pasal 116 ayat 3',
  'overtime.divisor': 'UU 27/2026 Pasal 116 ayat 3',
  'overtime.floor': 'PP 35/2021 Pasal 32',
  'overtime.workday': 'UU 27/2026 Pasal 116 ayat 2',
  'overtime.holiday5': 'UU 27/2026 Pasal 125 ayat 4',
  'overtime.holiday6': 'UU 27/2026 Pasal 125 ayat 3',
  'overtime.holiday6_short': 'PP 35/2021 Pasal 31',
  'overtime.max_day': 'UU 27/2026 Pasal 116 ayat 1',
  'overtime.max_week': 'UU 27/2026 Pasal 116 ayat 1',
  'attendance.absence': 'UU 27/2026 Pasal 149',
  'attendance.divisor': 'PP 36/2021 Pasal 17',
  'bpjs.health': 'Perpres 117/2026',
  'bpjs.health_company': 'Perpres 117/2026',
  'bpjs.health_cap': 'Perpres 117/2026',
  'bpjs.health_floor': 'Perpres 117/2026',
  'bpjs.jht': 'PP 46/2015',
  'bpjs.jht_company': 'PP 46/2015',
  'bpjs.jp': 'PP 45/2015',
  'bpjs.jp_company': 'PP 45/2015',
  'bpjs.jp_cap': 'Surat BPJS Ketenagakerjaan B/1226/022026, sejak Maret 2026',
  'bpjs.jkk_company': 'PP 44/2015',
  'bpjs.jkm_company': 'PP 44/2015',
  'thr.from_months': 'Permenaker 6/2016',
  'thr.full_months': 'Permenaker 6/2016',
};

const isObject = (value) => value != null && typeof value === 'object' && !Array.isArray(value);
const fill = (base, saved) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(saved)])].map((key) => [
  key, isObject(base[key]) && isObject(saved[key]) ? fill(base[key], saved[key]) : saved[key] ?? base[key],
]));

/** Lengkapi aturan dari database: kunci yang hilang memakai angka resmi, komponen sistem yang hilang ditambahkan. */
export function completeRules(saved = {}) {
  const rules = fill(OFFICIAL, saved);
  const known = new Set(rules.components.map((c) => c.key));
  rules.components = [...rules.components, ...COMPONENTS.filter((c) => !known.has(c.key))];
  return rules;
}

/** Satuan nilai gaji menurut cara hitungnya */
export const PER = { monthly: 'per bulan', daily: 'per hari', premium: 'per bulan', formula: 'untuk rumus' };
/** Komponen yang nilainya diisi per karyawan */
export const salaryFields = (rules) => rules.components.filter((c) => c.active && c.method in PER);

export const taxPolicies = (rules) => [...TAX_POLICIES, ...rules.tax.custom];
export const taxPolicy = (rules) => taxPolicies(rules).find((p) => p.id === rules.tax.policy) ?? TAX_POLICIES[0];

export const valueAt = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
export function setAt(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((target, key) => target[key], object)[last] = value;
}
/** Nilai ini berbeda dari angka resmi? */
export const isCustom = (rules, path) => JSON.stringify(valueAt(rules, path)) !== JSON.stringify(valueAt(OFFICIAL, path));
