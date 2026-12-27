// Daftar halaman. File halaman baru diunduh saat dibuka, supaya aplikasi cepat dibuka di HP.

const HR = ['admin'];
const APPROVER = ['admin', 'manager'];

export const ROUTES = [
  { path: '/beranda', title: 'Beranda', nav: 'beranda', page: () => import('./pages/home.js') },
  { path: '/informasi', title: 'Informasi', nav: 'informasi', page: () => import('./pages/posts.js') },
  { path: '/informasi/baru', title: 'Tulis Informasi', nav: 'informasi', page: () => import('./pages/post-form.js') },
  { path: '/informasi/:id', title: 'Informasi', nav: 'informasi', page: () => import('./pages/post.js') },
  { path: '/informasi/:id/ubah', title: 'Ubah Informasi', nav: 'informasi', page: () => import('./pages/post-form.js') },
  { path: '/absensi', title: 'Absensi Saya', nav: 'absensi', page: () => import('./pages/my-attendance.js') },
  { path: '/pengajuan', title: 'Pengajuan', nav: 'pengajuan', page: () => import('./pages/requests.js') },
  { path: '/pengajuan/baru', title: 'Buat Pengajuan', nav: 'pengajuan', page: () => import('./pages/request-types.js') },
  { path: '/pengajuan/baru/lembur', title: 'Pengajuan Lembur', nav: 'pengajuan', page: () => import('./pages/overtime-form.js') },
  { path: '/pengajuan/baru/koreksi', title: 'Koreksi Absen', nav: 'pengajuan', page: () => import('./pages/correction-form.js') },
  { path: '/pengajuan/baru/:type', title: 'Form Pengajuan', nav: 'pengajuan', page: () => import('./pages/leave-form.js') },
  { path: '/pengajuan/:kind/:id', title: 'Detail Pengajuan', nav: 'pengajuan', page: () => import('./pages/request-detail.js') },
  { path: '/slip', title: 'Slip Gaji', nav: 'slip', page: () => import('./pages/my-payslips.js') },
  { path: '/slip/:id', title: 'Slip Gaji', nav: 'slip', page: () => import('./pages/my-payslip.js') },
  { path: '/profil', title: 'Profil Saya', nav: 'profil', page: () => import('./pages/profile.js') },
  { path: '/menu', title: 'Menu', nav: 'menu', page: () => import('./pages/menu.js') },
  { path: '/panduan', title: 'Panduan', nav: 'panduan', page: () => import('./pages/manual.js') },

  { path: '/persetujuan', title: 'Persetujuan', nav: 'persetujuan', roles: APPROVER, page: () => import('./pages/approvals.js') },
  { path: '/kehadiran', title: 'Kehadiran', nav: 'kehadiran', roles: APPROVER, page: () => import('./pages/attendance-daily.js') },
  { path: '/kehadiran/rekap', title: 'Rekap Bulanan', nav: 'kehadiran', roles: APPROVER, page: () => import('./pages/attendance-monthly.js') },
  { path: '/kehadiran/catat', title: 'Catat Kehadiran', nav: 'kehadiran', roles: HR, page: () => import('./pages/attendance-form.js') },
  { path: '/kehadiran/alfa', title: 'Tandai Alfa', nav: 'kehadiran', roles: HR, page: () => import('./pages/absences.js') },
  { path: '/lembur', title: 'Lembur', nav: 'lembur', roles: APPROVER, page: () => import('./pages/overtime.js') },

  { path: '/karyawan', title: 'Karyawan', nav: 'karyawan', roles: HR, page: () => import('./pages/employees.js') },
  { path: '/karyawan/baru', title: 'Tambah Karyawan', nav: 'karyawan', roles: HR, page: () => import('./pages/employee-form.js') },
  { path: '/karyawan/impor', title: 'Impor Karyawan', nav: 'karyawan', roles: HR, page: () => import('./pages/employee-import.js') },
  { path: '/karyawan/:id', title: 'Detail Karyawan', nav: 'karyawan', roles: HR, page: () => import('./pages/employee-detail.js') },
  { path: '/karyawan/:id/ubah', title: 'Ubah Karyawan', nav: 'karyawan', roles: HR, page: () => import('./pages/employee-form.js') },
  { path: '/penggajian', title: 'Penggajian', nav: 'penggajian', roles: HR, page: () => import('./pages/payroll.js') },
  { path: '/penggajian/:id', title: 'Periode Gaji', nav: 'penggajian', roles: HR, page: () => import('./pages/payroll-period.js') },
  { path: '/penggajian/:id/:slip', title: 'Slip Karyawan', nav: 'penggajian', roles: HR, page: () => import('./pages/payroll-slip.js') },
  { path: '/laporan', title: 'Laporan', nav: 'laporan', roles: HR, page: () => import('./pages/reports.js') },
  { path: '/pengaturan', title: 'Pengaturan', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/company.js') },
  { path: '/pengaturan/perusahaan', title: 'Perusahaan Dan Lokasi', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/company.js') },
  { path: '/pengaturan/jam-kerja', title: 'Jam Kerja', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/workday.js') },
  { path: '/pengaturan/cuti', title: 'Cuti Dan Izin', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/leave.js') },
  { path: '/pengaturan/libur', title: 'Hari Libur', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/holidays.js') },
  { path: '/pengaturan/penggajian', title: 'Aturan Penggajian', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/payroll.js') },
  { path: '/pengaturan/departemen', title: 'Departemen', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/departments.js') },
  { path: '/pengaturan/riwayat', title: 'Riwayat Perubahan', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/history.js') },
  { path: '/pengaturan/cadangan', title: 'Cadangan Data', nav: 'pengaturan', roles: HR, page: () => import('./pages/settings/backup.js') },
];

/** Menu samping. Urutannya mengikuti seberapa sering dipakai. */
export const NAV = [
  { key: 'beranda', label: 'Beranda', icon: 'home' },
  { key: 'informasi', label: 'Informasi', icon: 'news' },
  { key: 'absensi', label: 'Absensi Saya', icon: 'attendance' },
  { key: 'pengajuan', label: 'Pengajuan', icon: 'request' },
  { key: 'slip', label: 'Slip Gaji', icon: 'slip' },
  { key: 'persetujuan', label: 'Persetujuan', icon: 'approve', roles: APPROVER, group: 'kelola' },
  { key: 'kehadiran', label: 'Kehadiran', icon: 'presence', roles: APPROVER, group: 'kelola' },
  { key: 'lembur', label: 'Lembur', icon: 'overtime', roles: APPROVER, group: 'kelola' },
  { key: 'karyawan', label: 'Karyawan', icon: 'people', roles: HR, group: 'kelola' },
  { key: 'penggajian', label: 'Penggajian', icon: 'payroll', roles: HR, group: 'kelola' },
  { key: 'laporan', label: 'Laporan', icon: 'report', roles: HR, group: 'kelola' },
  { key: 'pengaturan', label: 'Pengaturan', icon: 'settings', roles: HR, group: 'kelola' },
  { key: 'panduan', label: 'Panduan', icon: 'manual', group: 'bantuan' },
];
