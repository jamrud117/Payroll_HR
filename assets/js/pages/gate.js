// Layar sebelum masuk: masuk, aktivasi akun, admin pertama, dan pemeriksaan sambungan

import { $, html, paint } from '../core/dom.js';
import { AppError, connect, db, isConfigured, readable, rpc, run, setRemember } from '../core/api.js';
import { minuteOf, syncClock, today } from '../core/clock.js';
import { weekday } from '../core/date.js';
import { parse } from '../core/router.js';
import { buildDays, fromMinutes, span } from '../domain/workday.js';
import { checkbox, field, password, setError, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { notice } from '../ui/parts.js';
import { clockFace, runClock } from '../ui/clock-panel.js';
import { dayRail } from '../ui/rail.js';
import { openDialog } from '../ui/dialog.js';
import { toast, toastError } from '../ui/toast.js';

/** Versi database yang dibutuhkan aplikasi ini. Naikkan bersama app.meta di setup.sql. */
export const SCHEMA_VERSION = 2;

// Digambar bila database belum bisa dihubungi, jadi jadwal sebenarnya belum diketahui
const HOURS = { work_start: '08:00', lunch_start: '12:00', lunch_end: '13:00', work_end: '17:00' };
const DEFAULT_SCHEDULE = { water_breaks: [], water_break_minutes: 0, days: { 1: HOURS, 2: HOURS, 3: HOURS, 4: HOURS, 5: HOURS } };

let stop = () => {};

/** Urutan jam hari ini, dibaca dari kiri ke kanan di bawah garis hari */
const agenda = (day) => [
  ['Masuk', fromMinutes(day.start)],
  ...day.segments.filter((s) => s.kind !== 'work').map((s) => (s.kind === 'lunch' ? ['Istirahat', span(s.start, s.end)] : ['Water Break', fromMinutes(s.start)])),
  ['Pulang', fromMinutes(day.end)],
];

function frame(host, status, content) {
  stop();
  const schedule = status?.schedule ?? DEFAULT_SCHEDULE;
  const days = buildDays(schedule);
  const day = days[weekday(today())] ?? Object.values(days)[0];
  const off = status?.holiday ? { name: status.holiday } : weekday(today()) in days ? null : {};
  paint(host, html`<div class="gate">
    <aside class="gate-side" aria-label="Jam Kerja Hari Ini">
      <div class="gate-brand"><img src="assets/img/logo-light.svg" alt="" width="38" height="38"><span><span class="brand-name">PeopleHub</span><span class="brand-org">${status?.settings.company_name ?? 'Portal Karyawan'}</span></span></div>
      <div class="clock">${clockFace(day, off, schedule)}<div class="clock-rail">${dayRail(day, { minute: minuteOf() })}</div></div>
      ${status && !off && html`<dl class="gate-plan">${agenda(day).map(([label, time]) => html`<div><dt>${label}</dt><dd>${time}</dd></div>`)}</dl>`}
    </aside>
    <main class="gate-main">${content}</main>
  </div>`);
  stop = runClock($('.clock', host), day, off);
}

/** Pasang penangan submit dengan tanda sibuk pada tombolnya */
function onSubmit(host, rules, handler) {
  const form = $('form', host);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = validate(form, rules);
    const button = $('.btn:not([type="button"])', form);
    if (!data || button.getAttribute('aria-busy') === 'true') return;
    button.setAttribute('aria-busy', 'true');
    try {
      await handler(data, form);
    } catch (error) {
      toastError(error);
    } finally {
      button.removeAttribute('aria-busy');
    }
  });
  form.querySelector('input:not([type="checkbox"])')?.focus();
}

const passwordRule = { password: ({ password: p }) => (p.length < 8 || !/\d/.test(p) || !/[a-z]/i.test(p) ? 'Minimal 8 karakter, campur huruf dan angka.' : '') };
const repeatRule = { repeat: ({ password: p, repeat }) => (p !== repeat ? 'Belum sama dengan password di atas.' : '') };

async function signUp(email, secret, data) {
  const { data: result, error } = await db.auth.signUp({ email, password: secret, options: { data } });
  if (error) {
    const rejected = /database error/i.test(error.message);
    throw new AppError(rejected ? 'Kodenya tidak cocok atau sudah dipakai. Periksa lagi, atau minta kode baru.' : readable(error), error.code);
  }
  if (!result.session) await run(db.auth.signInWithPassword({ email, password: secret }));
}

// Masuk -------------------------------------------------------------------------------------------------------

function login(host, status, done) {
  frame(host, status, html`<form class="gate-form" novalidate>
    <header><h1>Masuk</h1><p>Gunakan email yang didaftarkan HR.</p></header>
    ${field({ name: 'email', type: 'email', label: 'Email', required: true, autocomplete: 'username', inputmode: 'email' })}
    ${password({ name: 'password', label: 'Password', autocomplete: 'current-password' })}
    ${checkbox({ name: 'remember', label: 'Ingat Saya Di Perangkat Ini', checked: true })}
    <button class="btn btn-block">Masuk</button>
    <p class="gate-alt"><a class="link" href="#/aktivasi">Aktivasi Akun Baru</a><button type="button" class="link" data-forgot>Lupa Password?</button></p>
  </form>`);
  $('[data-forgot]', host).addEventListener('click', () => openDialog(html`
    <div class="dialog-body"><h2>Lupa Password?</h2>
      <p>Hubungi HR dan minta reset akses. Anda akan menerima kode aktivasi baru untuk membuat password baru.</p>
      <p>Data absensi, cuti, dan slip gaji Anda tidak berubah.</p></div>
    <div class="dialog-foot"><a class="btn btn-quiet" href="#/aktivasi" data-close>Saya Sudah Punya Kode</a><button class="btn">Mengerti</button></div>`));
  onSubmit(host, {}, async ({ email, password: secret, remember }) => {
    setRemember(remember);
    const { error } = await db.auth.signInWithPassword({ email: email.toLowerCase(), password: secret });
    if (error) throw new AppError(readable(error), error.code);
    await done();
  });
}

// Aktivasi -------------------------------------------------------------------------------------------------------

const REASONS = {
  salah: 'Email atau kode aktivasi tidak cocok.',
  terkunci: 'Terlalu banyak percobaan. Tunggu 15 menit, lalu coba lagi.',
  kedaluwarsa: 'Kode ini sudah lewat 14 hari. Minta kode baru ke HR.',
};

function activate(host, status, done) {
  const { query } = parse();
  frame(host, status, html`<form class="gate-form" novalidate>
    <header><h1>Aktivasi Akun</h1><p>Masukkan email dan kode aktivasi yang Anda terima dari HR.</p></header>
    ${field({ name: 'email', type: 'email', label: 'Email', required: true, value: query.email, autocomplete: 'username', inputmode: 'email' })}
    ${field({ name: 'code', label: 'Kode Aktivasi', required: true, value: query.kode, placeholder: 'ABCD-2345', maxlength: 12, autocomplete: 'one-time-code' })}
    <button class="btn btn-block">Lanjut</button>
    <p class="gate-alt"><a class="link" href="#/masuk">Sudah Punya Akun? Masuk</a></p>
  </form>`);
  onSubmit(host, {}, async ({ email, code }, form) => {
    const result = await rpc('check_activation', { p_email: email, p_code: code });
    if (result.reason === 'sudah_aktif') {
      toast('Akun ini sudah aktif. Silakan masuk.');
      location.hash = '#/masuk';
      return;
    }
    if (!result.ok) {
      setError(form, 'code', REASONS[result.reason] ?? REASONS.salah).focus();
      return;
    }
    frame(host, status, html`<form class="gate-form" novalidate>
      <header><h1>Halo, ${result.name.split(' ')[0]}</h1><p>Kode cocok. Buat password untuk masuk ke akun Anda.</p></header>
      <input type="hidden" name="email" value="${email}" autocomplete="username">
      ${password({ name: 'password', label: 'Password Baru', hint: 'Minimal 8 karakter, campur huruf dan angka.' })}
      ${password({ name: 'repeat', label: 'Ulangi Password' })}
      <button class="btn btn-block">Aktifkan Akun</button>
    </form>`);
    onSubmit(host, { ...passwordRule, ...repeatRule }, async ({ password: secret }) => {
      setRemember(true);
      await signUp(email.toLowerCase(), secret, { activation_code: code });
      history.replaceState(null, '', '#/beranda');
      await done();
    });
  });
}

// Admin pertama ---------------------------------------------------------------------------------------------------

function firstAdmin(host, status, done) {
  frame(host, status, html`<form class="gate-form" novalidate>
    <header><h1>Buat Akun HR Pertama</h1><p>Database sudah siap. Akun ini memegang akses penuh dan bisa menambahkan HR lain nanti.</p></header>
    ${field({ name: 'code', label: 'Kode Setup', required: true, placeholder: 'ABCD-2345', maxlength: 12, help: 'Kode ini tampil di hasil SQL Editor setelah setup.sql dijalankan. Kalau hilang, jalankan lagi file yang sama untuk mendapat kode baru. Data tidak berubah.' })}
    <div class="grid">${field({ name: 'full_name', label: 'Nama Lengkap', required: true, autocomplete: 'name', span: 8 })}${field({ name: 'employee_no', label: 'ID Karyawan', required: true, value: 'HR001', span: 4 })}</div>
    ${field({ name: 'email', type: 'email', label: 'Email', required: true, autocomplete: 'username' })}
    ${password({ name: 'password', label: 'Password', hint: 'Minimal 8 karakter, campur huruf dan angka.' })}
    <button class="btn btn-block">Buat Akun Dan Masuk</button>
  </form>`);
  onSubmit(host, passwordRule, async (data) => {
    setRemember(true);
    await signUp(data.email.toLowerCase(), data.password, { setup_code: data.code, full_name: data.full_name, employee_no: data.employee_no });
    location.hash = '#/beranda';
    await done();
  });
}

// Pemeriksaan sambungan ---------------------------------------------------------------------------------------------

async function inspect(url, key) {
  const steps = [
    ['Alamat Dan Kunci Terisi', /^https?:\/\/\S+$/.test(url) && key.length > 20, 'Isi SUPABASE_URL dan SUPABASE_KEY di file assets/js/config.js.'],
    ['Bukan Secret Key', !/^sb_secret_/.test(key), 'Yang diisi adalah secret key. Ganti dengan publishable key, lalu buat ulang secret key itu di Supabase karena sudah pernah terpajang.'],
  ];
  if (steps.every((s) => s[1])) {
    const { data, error } = await connect(url, key).rpc('app_status');
    const offline = error && /fetch|network|load failed/i.test(error.message);
    const badKey = error && /api key/i.test(error.message);
    steps.push(['Supabase Menjawab', !offline, 'Alamatnya tidak bisa dihubungi. Periksa SUPABASE_URL dan koneksi internet. Project paket gratis juga berhenti sendiri bila seminggu tidak dipakai: buka dasbor Supabase, lalu klik Resume project.']);
    if (!offline) steps.push(['Kunci Diterima', !badKey, 'Kunci ditolak. Salin lagi Publishable key dari tombol Connect di dasbor project.']);
    if (!offline && !badKey) steps.push(['Database Terpasang', !!data, 'Fungsi database belum ada. Buka SQL Editor di Supabase, tempel seluruh isi supabase/setup.sql, lalu klik Run.']);
    if (data) steps.push(['Versi Database Sesuai', data.schema_version >= SCHEMA_VERSION, 'Aplikasinya sudah versi baru, databasenya belum. Buka SQL Editor di Supabase, tempel seluruh isi supabase/setup.sql yang baru, lalu klik Run. Data yang ada tidak berubah.']);
  }
  return steps;
}

const checklist = (steps) => html`<ul class="checks">${steps.map(([title, ok, fix]) => html`<li class="${ok ? 'ok' : 'bad'}">${icon(ok ? 'check-circle' : 'x-circle')}<span><b>${title}</b>${!ok && html`<small>${fix}</small>`}</span></li>`)}</ul>`;

function diagnose(host, status, done, { url, key }) {
  frame(host, null, html`<form class="gate-form" style="max-width:46rem" novalidate>
    <header><h1>Aplikasi Belum Tersambung</h1><p>Selesaikan tanda silang di bawah, lalu muat ulang halaman ini.</p></header>
    <div data-steps>${notice('Memeriksa sambungan...', { name: 'refresh' })}</div>
    <button class="btn btn-block" data-retry type="button">Muat Ulang</button>
    ${!isConfigured && html`<hr><p>Atau tempel nilainya di sini untuk mengetes dan membuat isi file <b>config.js</b>.</p>
      ${field({ name: 'url', label: 'Project URL', required: true, placeholder: 'https://xxxx.supabase.co' })}
      ${field({ name: 'key', label: 'Publishable Key', required: true, placeholder: 'sb_publishable_...' })}
      <button class="btn btn-quiet btn-block">Tes Dan Buat Isi config.js</button><div data-result></div>`}
  </form>`);
  $('[data-retry]', host).addEventListener('click', () => location.reload());
  inspect(url, key).then((steps) => paint($('[data-steps]', host), checklist(steps)));
  if (isConfigured) return;
  $('form', host).addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = validate(event.target);
    if (!data) return;
    const clean = data.url.replace(/\/(rest\/v1)?\/?$/, '');
    const steps = await inspect(clean, data.key);
    const code = `export const SUPABASE_URL = '${clean}';\nexport const SUPABASE_KEY = '${data.key}';`;
    paint($('[data-result]', host), html`${checklist(steps)}${steps.every((s) => s[1]) && html`<p style="margin:1rem 0 .8rem">Semua cocok. Ganti isi <b>assets/js/config.js</b> dengan ini:</p><code class="code">${code}</code>`}`);
  });
}

// Pintu masuk -----------------------------------------------------------------------------------------------------------

const VIEWS = { masuk: login, aktivasi: activate };

export async function showGate(host, { done, status, problem }) {
  const draw = () => {
    if (problem) return diagnose(host, status, done, problem);
    if (!status.has_admin) return firstAdmin(host, status, done);
    return (VIEWS[parse().path.slice(1)] ?? login)(host, status, done);
  };
  if (status) syncClock(status.server_time, status.settings.timezone);
  addEventListener('hashchange', draw);
  draw();
  return () => {
    removeEventListener('hashchange', draw);
    stop();
  };
}
