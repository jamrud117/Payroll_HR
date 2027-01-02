// Jam server. Jam di perangkat bisa salah atau diubah, jadi selalu dikoreksi ke waktu server.

// Indonesia tidak memakai waktu musim panas, jadi selisih tiap zona ke UTC selalu sama
const HOUR = 3600000;
const ZONES = { 'Asia/Jakarta': 7 * HOUR, 'Asia/Makassar': 8 * HOUR, 'Asia/Jayapura': 9 * HOUR };

let offset = 0;
let zone = ZONES['Asia/Jakarta'];

/** Selisih jam perangkat ini dengan jam server, dalam milidetik */
export const clockOffset = (serverTime) => Date.parse(serverTime) - Date.now();

export function syncClock(difference, timezone) {
  offset = difference;
  zone = ZONES[timezone];
}

export const now = () => new Date(Date.now() + offset);
/** Waktu perusahaan sebagai teks: '2027-01-06T08:42:17.000Z'. Huruf Z di ujungnya diabaikan. */
export const localOf = (timestamp) => new Date(+new Date(timestamp) + zone).toISOString();

export const today = () => localOf(now()).slice(0, 10);
export const thisMonth = () => today().slice(0, 7);
/** Jam berjalan: ['08', '42', '17'] */
export const clockParts = () => localOf(now()).slice(11, 19).split(':');
/** Menit sejak tengah malam, menurut zona waktu perusahaan */
export const minuteOf = (timestamp = now()) => Math.floor(((+new Date(timestamp) + zone) % (24 * HOUR)) / 1000) / 60;
/** Detik terakhir pada tanggal itu, menurut zona waktu perusahaan */
export const endOfDay = (date) => new Date(Date.parse(`${date}T23:59:59Z`) - zone).toISOString();

/** Panggil fn setiap detik, tepat di pergantian detik. Mengembalikan fungsi untuk berhenti. */
export function everySecond(fn) {
  let timer;
  const loop = () => {
    fn();
    timer = setTimeout(loop, 1000 - (now().getTime() % 1000) + 5);
  };
  loop();
  return () => clearTimeout(timer);
}
