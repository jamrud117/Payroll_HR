// Sambungan ke Supabase dan penerjemahan pesan galat ke bahasa yang jelas

import { SUPABASE_KEY, SUPABASE_URL } from '../config.js';

export const isConfigured = /^https?:\/\/[^\s]+$/.test(SUPABASE_URL) && SUPABASE_KEY.length > 20;

// "Ingat saya" menentukan apakah sesi bertahan setelah browser ditutup.
const REMEMBER = 'peoplehub-ingat';
export function setRemember(yes) {
  localStorage.setItem(REMEMBER, yes ? 'ya' : 'tidak');
}
/** Penyimpanan di perangkat ini, hilang bersama browser bila "Ingat saya" tidak dicentang */
export const storage = {
  getItem: (key) => sessionStorage.getItem(key) ?? localStorage.getItem(key),
  setItem: (key, value) => (localStorage.getItem(REMEMBER) === 'tidak' ? sessionStorage : localStorage).setItem(key, value),
  removeItem: (key) => {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  },
};

// Server auth membatasi permintaan per alamat IP, padahal semua orang di WiFi kantor memakai
// alamat yang sama. Bila perpanjangan sesi ditolak sementara (429) saat jam masuk, perlakukan
// sebagai gangguan sebentar supaya dicoba lagi, bukan membuat karyawan keluar sendiri.
async function patientFetch(url, options) {
  const response = await fetch(url, options);
  const busy = response.status === 429 && String(url).includes('grant_type=refresh_token');
  return busy ? new Response(response.body, { status: 503, headers: response.headers }) : response;
}

const SESSION = 'peoplehub-sesi';
export const connect = (url, key) => window.supabase.createClient(url, key, {
  auth: { storage, storageKey: SESSION, detectSessionInUrl: false },
  global: { fetch: patientFetch },
});

export const db = isConfigured ? connect(SUPABASE_URL, SUPABASE_KEY) : null;

/** Siapa yang terakhir masuk di perangkat ini, terbaca tanpa menunggu server memperpanjang sesinya */
export function savedUser() {
  try {
    return JSON.parse(storage.getItem(SESSION))?.user.id;
  } catch {
    return undefined;
  }
}

export class AppError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

const AUTH = {
  invalid_credentials: 'Email atau password salah.',
  email_not_confirmed: 'Email belum terkonfirmasi. Minta HR mereset akses Anda.',
  weak_password: 'Password terlalu lemah. Pakai minimal 8 karakter, campur huruf dan angka.',
  same_password: 'Password baru harus berbeda dari yang lama.',
  user_already_exists: 'Akun ini sudah aktif. Langsung masuk saja.',
  signup_disabled: 'Pendaftaran akun dimatikan di Supabase. Nyalakan "Allow new users to sign up" di menu Authentication.',
  email_address_invalid: 'Alamat email ditolak. Pakai email dengan domain yang benar-benar ada.',
  over_request_rate_limit: 'Terlalu banyak yang masuk atau mencoba dari jaringan ini. Tunggu beberapa menit, lalu coba lagi.',
  session_not_found: 'Sesi Anda berakhir. Silakan masuk lagi.',
};
const DATABASE = {
  23503: 'Data ini masih dipakai di tempat lain, jadi tidak bisa dihapus.',
  23505: 'Data yang sama sudah ada.',
  23514: 'Ada isian yang tidak sesuai aturan. Periksa lagi angkanya.',
  '22P02': 'Ada isian dengan format yang salah.',
  57014: 'Server terlalu lama menjawab. Coba persempit rentang tanggalnya.',
  PGRST002: 'Database sedang bersiap. Coba lagi beberapa detik lagi.',
  PGRST202: 'Database belum sesuai versi aplikasi. Jalankan ulang supabase/setup.sql.',
  PGRST301: 'Sesi Anda berakhir. Silakan masuk lagi.',
};

export function readable(error) {
  const { code, message = '' } = error ?? {};
  if (AUTH[code]) return AUTH[code];
  if (/invalid login credentials/i.test(message)) return AUTH.invalid_credentials;
  // Pesan dari fungsi database sudah berbahasa Indonesia.
  if (code === 'P0001' || (code === '42501' && !/permission denied|row-level security/.test(message))) return message;
  if (code === '42501') return 'Anda tidak punya akses untuk melakukan ini.';
  if (DATABASE[code]) return DATABASE[code];
  if (/fetch|network|load failed/i.test(message)) return 'Tidak bisa terhubung ke server. Periksa koneksi internet, lalu coba lagi.';
  if (/mime type/i.test(message)) return 'Jenis file tidak didukung. Pakai foto (JPG, PNG, WebP) atau PDF.';
  if (/exceeded the maximum allowed size/i.test(message)) return 'Ukuran file terlalu besar. Maksimal 5 MB.';
  return message || 'Terjadi kesalahan yang tidak dikenal.';
}

/** Fungsi database yang hanya membaca. Yang lain dianggap menyimpan sesuatu. */
const READS = new Set([
  'app_status', 'attendance_matrix', 'attendance_summary', 'bootstrap', 'check_activation', 'daily_stats', 'feedback_feed', 'hr_names', 'leave_balances', 'missing_attendance',
  'open_feedback', 'open_post', 'open_request', 'payroll_checks', 'payroll_overtime', 'post_feed', 'preview_flow', 'request_feed', 'special_days',
]);
let writes = 0;
/** Berapa kali data disimpan dari sini. Data yang diambil sebelum angkanya naik sudah basi. */
export const writeCount = () => writes;

/** Jalankan kueri Supabase; lempar AppError bila gagal. reading: kueri ini tidak mengubah apa pun. */
export async function run(query, reading = query.method === 'GET' || query.method === 'HEAD') {
  const { data, error } = await query;
  if (error) throw new AppError(readable(error), error.code);
  if (!reading) writes += 1;
  return data;
}

export const rpc = (name, args) => run(db.rpc(name, args), READS.has(name));

/** Ambil semua baris, melewati batas 1.000 baris per permintaan */
export async function fetchAll(build, size = 1000) {
  const rows = [];
  for (let from = 0; ; from += size) {
    const chunk = await run(build().range(from, from + size - 1));
    rows.push(...chunk);
    if (chunk.length < size) return rows;
  }
}
