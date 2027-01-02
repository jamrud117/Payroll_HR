// Titik mulai aplikasi

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { AppError, db, isConfigured, rpc, savedUser } from './core/api.js';
import { startLive, stopLive, onChange } from './core/live.js';
import { forgetPages } from './core/page.js';
import { preloadAll, preloadPage, reloadPage, startRouter, stopRouter, watchMenu } from './core/router.js';
import { app, clearApp, loadApp, onAppChange, restoreApp, SCHEMA_VERSION } from './core/store.js';
import { debounce, html, paint } from './core/dom.js';
import { forgetEmployees } from './services/employees.js';
import { applyBrand, savedBrand } from './ui/brand.js';
import { renderShell } from './ui/shell.js';
import { toast, toastError } from './ui/toast.js';

const host = document.getElementById('app');
let gate = null; // layar masuk yang sedang tampil: { close }
let shell = null;

const outdated = () => app.version < SCHEMA_VERSION;
/** Yang menentukan menu dan halaman mana yang boleh dibuka */
const access = () => `${app.me?.role} ${app.me?.is_super} ${app.approver}`;

/** Layar masuk, aktivasi, atau pemeriksaan sambungan. Semua data pemakai sebelumnya dilupakan. */
async function openGate() {
  if (gate) return; // sudah dibuka oleh sebab lain, misalnya sesi yang dicabut
  gate = { close: () => {} };
  stopLive();
  stopRouter();
  shell?.destroy();
  shell = null;
  clearApp();
  forgetPages();
  forgetEmployees();
  const problem = { url: SUPABASE_URL, key: SUPABASE_KEY };
  const [screen, status] = await Promise.all([import('./pages/gate.js').catch(console.error), isConfigured ? rpc('app_status').catch(console.error) : null]);
  if (!screen) {
    paint(host, html`<div class="boot"><p>Layar masuk belum bisa dimuat. Periksa koneksi internet.</p><a class="btn" href="./">Muat Ulang</a></div>`);
    return;
  }
  if (status) applyBrand(status.settings);
  gate.close = screen.default(host, { done: openApp, status, problem: status?.schema_version >= SCHEMA_VERSION ? null : problem });
}

/** Kerangka, sambungan langsung, dan halaman untuk pemakai yang sedang masuk */
function drawApp() {
  stopRouter();
  shell?.destroy();
  shell = renderShell(host, { onSignOut: () => db.auth.signOut() });
  startLive((note) => toast(note.body ? `${note.title}. ${note.body}` : note.title));
  return startRouter(shell.outlet, (route) => shell.highlight(route));
}

/** Ambil data bersama yang terbaru, lalu sesuaikan yang sedang tampil */
async function freshen(latest = loadApp()) {
  const before = access();
  const changed = await latest;
  if (!app.me) return; // sudah keluar selagi menunggu
  if (outdated()) await openGate();
  else if (access() !== before) await drawApp();
  else if (changed) await reloadPage();
}

/** Sesinya tidak diterima server, atau server tidak terjangkau saat pertama dibuka di perangkat ini */
async function giveUp(error) {
  const { data } = await db.auth.getSession();
  toastError(data.session ? error : new AppError('Sesi Anda berakhir. Silakan masuk lagi.'));
  clearApp();
  if (refused(error)) await db.auth.signOut({ scope: 'local' });
  await openGate();
}
const refused = (error) => error.code === '42501' || error.code === 'PGRST301';

async function openApp() {
  // Pernah dibuka di perangkat ini: langsung tampil dengan data kunjungan terakhir, yang terbaru menyusul
  const latest = loadApp();
  const quick = restoreApp();
  if (!quick) await latest;
  if (outdated()) {
    await openGate(); // berkas aplikasi sudah baru, databasenya belum
    return;
  }
  gate?.close();
  gate = null;
  if (!location.hash || /^#\/(masuk|aktivasi)/.test(location.hash)) history.replaceState(null, '', '#/beranda');
  const opened = drawApp();
  if (quick) freshen(latest).catch((error) => (refused(error) ? giveUp(error) : toastError(error)));
  await opened;
  if (app.me) preloadAll(); // belum kembali ke layar masuk selagi menunggu
}

const refreshApp = debounce(() => app.me && freshen().catch(console.error), 500);

async function boot() {
  applyBrand(savedBrand());
  // Hosting statis seperti GitHub Pages tidak bisa mengirim header X-Frame-Options, jadi
  // aplikasinya sendiri yang menolak tampil di dalam bingkai situs lain.
  if (window.top !== window.self) {
    paint(host, html`<div class="boot"><a class="btn" href="${location.href}" target="_top">Buka Aplikasi</a></div>`);
    return;
  }
  if (!isConfigured) {
    await openGate();
    return;
  }

  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && app.me) setTimeout(openGate);
  });
  onAppChange(() => applyBrand(app.settings));
  onChange(['notifications', 'leave_requests', 'overtime_requests', 'attendance_corrections', 'company_settings', 'work_schedules', 'holidays', 'departments', 'day_plans', 'posts'], refreshApp);

  // Kembali ke aplikasi setelah lama ditinggal (HP terkunci): segarkan jam dan data.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (app.me && hiddenAt && Date.now() - hiddenAt > 60000) {
      freshen().catch(console.error);
      reloadPage().catch(console.error);
    }
  });
  addEventListener('online', () => app.me && reloadPage().catch(console.error));

  watchMenu();
  document.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-href]');
    if (row && !event.target.closest('a, button, input, label') && !getSelection().toString()) location.hash = row.dataset.href;
  });

  if (!savedUser()) {
    await openGate();
    return;
  }
  preloadPage();
  await openApp().catch(giveUp);
}

boot();
