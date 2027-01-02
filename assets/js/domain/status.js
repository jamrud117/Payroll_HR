// Daftar status kehadiran: nama, huruf untuk matriks bulanan, dan warna

export const STATUS = {
  hadir: { label: 'Hadir', letter: 'H', tone: 'hadir' },
  setengah_hari: { label: 'Setengah Hari', letter: '½', tone: 'hadir' },
  izin: { label: 'Izin', letter: 'I', tone: 'izin' },
  sakit: { label: 'Sakit', letter: 'S', tone: 'sakit' },
  cuti: { label: 'Cuti Tahunan', letter: 'C', tone: 'cuti' },
  cuti_khusus: { label: 'Cuti Khusus', letter: 'K', tone: 'cuti' },
  cuti_pengganti: { label: 'Cuti Pengganti', letter: 'P', tone: 'cuti' },
  dinas: { label: 'Dinas Luar', letter: 'D', tone: 'dinas' },
  training: { label: 'Training', letter: 'T', tone: 'dinas' },
  alfa: { label: 'Alfa', letter: 'A', tone: 'alfa' },
};

export const REQUEST_STATUS = {
  pending: { label: 'Menunggu', tone: 'tunggu' },
  approved: { label: 'Disetujui', tone: 'hadir' },
  rejected: { label: 'Ditolak', tone: 'alfa' },
  cancelled: { label: 'Dibatalkan', tone: 'netral' },
};

export const ROLE = { admin: 'HR', manager: 'Atasan', employee: 'Karyawan' };
export const roleOf = ({ role, is_super: isSuper }) => (isSuper ? 'Super Admin' : ROLE[role]);

/** Keterangan di bawah nama: departemen, atau jabatan bila departemennya belum diisi */
export const unitOf = ({ department, position, role }) => department || position || ROLE[role];
export const EMPLOYMENT = { tetap: 'Tetap', kontrak: 'Kontrak', magang: 'Magang', harian: 'Harian' };
export const POST_CATEGORY = { libur: 'Libur', peraturan: 'Peraturan', acara: 'Acara', umum: 'Umum' };
export const FEEDBACK_CATEGORY = { kritik: 'Kritik', saran: 'Saran' };
export const POST_STATUS = {
  pending: { label: 'Menunggu', tone: 'tunggu' },
  published: { label: 'Tampil', tone: 'hadir' },
  rejected: { label: 'Ditolak', tone: 'alfa' },
};
export const HOLIDAY_KIND = { nasional: 'Libur Nasional', cuti_bersama: 'Cuti Bersama', perusahaan: 'Libur Perusahaan' };
/** Cuti bersama belum tentu libur; HR memilih per tanggal */
export const HOLIDAY_RULE = {
  libur: { label: 'Libur', is_off: true, uses_quota: false },
  potong: { label: 'Libur, Potong Cuti', is_off: true, uses_quota: true },
  masuk: { label: 'Tetap Masuk', is_off: false, uses_quota: false },
};
/** Hasil pengaturan libur per unit atau perorangan. short = sebutan di kalender dan absensi karyawan. */
export const DAY_EFFECT = {
  libur: { label: 'Libur Dibayar', short: 'Libur', tone: 'hadir', note: 'Bukan hari kerja dan gajinya tetap penuh.' },
  potong_cuti: { label: 'Potong Cuti Masing-Masing', short: 'Libur, Potong Cuti', tone: 'cuti', note: 'Saldo cuti tahunan tiap orang berkurang sesuai jumlah harinya. Yang tetap absen hari itu tidak dipotong.' },
  tanpa_upah: { label: 'Tidak Dibayar', short: 'Libur Tidak Dibayar', tone: 'alfa', note: 'Gaji dipotong per hari, sama seperti izin tidak dibayar. Pakai bila sudah disepakati dengan karyawannya.' },
  masuk: { label: 'Tetap Masuk', short: 'Tetap Masuk', tone: 'izin', note: 'Hari libur menjadi hari kerja biasa, misalnya untuk tukar hari.' },
};
/** Nasib hari yang memotong cuti bila saldonya tidak cukup */
export const SHORTFALL = { pinjam: 'Pinjam Dari Jatah Berikutnya', tanpa_upah: 'Hari Kurangnya Tidak Dibayar', libur: 'Hari Kurangnya Tetap Dibayar' };
export const holidayRule = (h) => (!h.is_off ? 'masuk' : h.uses_quota ? 'potong' : 'libur');
export const PERIOD_STATUS = {
  draft: { label: 'Draf', tone: 'tunggu' },
  final: { label: 'Ditutup', tone: 'izin' },
  paid: { label: 'Dibayar', tone: 'hadir' },
};
export const PTKP = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'];

/** Status yang masih boleh punya jam masuk dan pulang */
export const HAS_CLOCK = new Set(['hadir', 'setengah_hari', 'dinas', 'training']);
