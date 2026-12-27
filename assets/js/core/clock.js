// Jam server. Jam di perangkat bisa salah atau diubah, jadi selalu dikoreksi ke waktu server.

let offset = 0;
let zone = 'Asia/Jakarta';

export const timezone = () => zone;

export function syncClock(serverTime, tz) {
  offset = Date.parse(serverTime) - Date.now();
  if (tz) zone = tz;
}

export const now = () => new Date(Date.now() + offset);

function parts(date) {
  const text = date.toLocaleString('sv-SE', { timeZone: zone });
  return { date: text.slice(0, 10), h: +text.slice(11, 13), m: +text.slice(14, 16), s: +text.slice(17, 19) };
}

export const today = () => parts(now()).date;
export const thisMonth = () => today().slice(0, 7);
/** Menit sejak tengah malam, menurut zona waktu perusahaan */
export function minuteOf(timestamp = now()) {
  const p = parts(new Date(timestamp));
  return p.h * 60 + p.m + p.s / 60;
}

/** Jam berjalan: [08, 42, 17] */
export function clockParts() {
  const p = parts(now());
  return [p.h, p.m, p.s].map((n) => String(n).padStart(2, '0'));
}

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
