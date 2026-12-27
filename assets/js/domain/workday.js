// Hari kerja: jam masuk, water break, istirahat, jam pulang. Semua dalam menit sejak tengah malam.

export const toMinutes = (time) => +time.slice(0, 2) * 60 + +time.slice(3, 5);
export const fromMinutes = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}.${String(Math.floor(m % 60)).padStart(2, '0')}`;

/** Nilai untuk isian jam: 1035 menjadi '17:15' */
export const timeValue = (m) => fromMinutes(m).replace('.', ':');

const DAY_NAMES = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/** Rangkai satu hari kerja dari jam di jadwal. Water break yang jatuh di luar jam kerja atau saat istirahat dilewati. */
function buildDay(hours, { water_breaks: waterBreaks, water_break_minutes: length }) {
  const start = toMinutes(hours.work_start);
  const end = toMinutes(hours.work_end);
  const lunch = hours.lunch_start ? { kind: 'lunch', start: toMinutes(hours.lunch_start), end: toMinutes(hours.lunch_end) } : null;
  const water = waterBreaks.map((time) => ({ kind: 'water', start: toMinutes(time), end: toMinutes(time) + length }))
    .filter((w) => w.end > w.start && w.start >= start && w.end <= end && !(lunch && w.start < lunch.end && w.end > lunch.start));
  const pauses = [lunch, ...water].filter(Boolean).sort((a, b) => a.start - b.start);

  const segments = [];
  let cursor = start;
  for (const pause of pauses) {
    if (pause.start > cursor) segments.push({ kind: 'work', start: cursor, end: pause.start });
    segments.push(pause);
    cursor = pause.end;
  }
  if (cursor < end) segments.push({ kind: 'work', start: cursor, end });

  return {
    start,
    end,
    lunch,
    segments,
    // Lama kerja bersih: istirahat tidak dihitung, water break dihitung
    work: end - start - (lunch ? lunch.end - lunch.start : 0),
    // Rentang yang digambar, sekitar satu jam sebelum masuk sampai sesudah pulang
    from: Math.floor((start - 45) / 30) * 30,
    to: Math.ceil((end + 45) / 30) * 30,
  };
}

/** Semua hari kerja dalam satu jadwal { 1: Senin, ..., 7: Minggu }, digambar dengan skala yang sama */
export function buildDays(schedule) {
  const days = Object.entries(schedule.days).map(([n, hours]) => [n, buildDay(hours, schedule)]);
  const from = Math.min(...days.map(([, d]) => d.from));
  const to = Math.max(...days.map(([, d]) => d.to));
  return Object.fromEntries(days.map(([n, d]) => [n, { ...d, from, to }]));
}

/** Hari berurutan yang jamnya sama digabung: [{ label: 'Senin - Kamis', day }, { label: 'Jumat', day }] */
export function groupDays(days) {
  const key = (d) => [d.start, d.end, d.lunch?.start, d.lunch?.end].join();
  const groups = [];
  for (let n = 1; n <= 7; n++) {
    if (!days[n]) continue;
    const last = groups.at(-1);
    if (last?.until === n - 1 && key(last.day) === key(days[n])) last.until = n;
    else groups.push({ from: n, until: n, day: days[n] });
  }
  return groups.map(({ from, until, day }) => ({ label: from === until ? DAY_NAMES[from] : `${DAY_NAMES[from]} - ${DAY_NAMES[until]}`, day }));
}

/** Batas setengah hari: pulang saat istirahat mulai, atau masuk saat istirahat selesai */
export const halfDay = ({ start, end, lunch }) => (lunch ? { leave: lunch.start, resume: lunch.end } : { leave: (start + end) / 2, resume: (start + end) / 2 });

export const span = (start, end) => `${fromMinutes(start)} - ${fromMinutes(end)}`;

const words = (minutes) => {
  const total = Math.max(1, Math.ceil(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h && `${h} jam`, m && `${m} menit`].filter(Boolean).join(' ');
};

/** Kalimat keadaan sekarang. `off` diisi { name } bila libur nasional, {} bila akhir pekan. */
export function describeDay(day, minute, off) {
  if (off) return off.name ? `Libur: ${off.name}.` : 'Hari ini bukan hari kerja.';
  if (minute < day.start) return `Jam kerja mulai pukul ${fromMinutes(day.start)}, ${words(day.start - minute)} lagi.`;
  if (minute >= day.end) return `Jam kerja selesai pukul ${fromMinutes(day.end)}.`;
  const index = day.segments.findIndex((s) => minute >= s.start && minute < s.end);
  const now = day.segments[index];
  if (now.kind === 'lunch') return `Istirahat sampai ${fromMinutes(now.end)}, sisa ${words(now.end - minute)}.`;
  if (now.kind === 'water') return `Water break sampai ${fromMinutes(now.end)}, sisa ${words(now.end - minute)}.`;
  const next = day.segments[index + 1];
  const name = next ? { lunch: 'Istirahat', water: 'Water break' }[next.kind] : 'Pulang';
  return `Jam kerja. ${name} pukul ${fromMinutes(now.end)}, ${words(now.end - minute)} lagi.`;
}
