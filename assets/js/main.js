// Titik mulai aplikasi

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { db, isConfigured, rpc } from './core/api.js';
import { startLive, stopLive, onChange } from './core/live.js';
import { reloadPage, startRouter, stopRouter } from './core/router.js';
import { app, clearApp, loadApp } from './core/store.js';
import { debounce, html, paint } from './core/dom.js';
import { SCHEMA_VERSION, showGate } from './pages/gate.js';
import { renderShell } from './ui/shell.js';
import { toast, toastError } from './ui/toast.js';

const host = document.getElementById('app');
let closeGate = null;
let shell = null;

async function openGate() {
  stopLive();
  stopRouter();
  shell?.destroy();
  shell = null;
  clearApp();
  const problem = { url: SUPABASE_URL, key: SUPABASE_KEY };
  let status = null;
  if (isConfigured) status = await rpc('app_status').catch(console.error);
  closeGate?.();
  closeGate = await showGate(host, { done: openApp, status, problem: status?.schema_version >= SCHEMA_VERSION ? null : problem });
}

async function openApp() {
  await loadApp();
  if (app.version < SCHEMA_VERSION) {
    await openGate(); // berkas aplikasi sudah baru, databasenya belum
    return;
  }
  closeGate?.();
  closeGate = null;
  if (!location.hash || /^#\/(masuk|aktivasi)/.test(location.hash)) history.replaceState(null, '', '#/beranda');
  shell = renderShell(host, { onSignOut: () => db.auth.signOut() });
  startLive((note) => toast(note.body ? `${note.title}. ${note.body}` : note.title));
  await startRouter(shell.outlet, (route) => shell.highlight(route));
}

const refreshApp = debounce(() => app.me && loadApp().catch(console.error), 500);

async function boot() {
  // Hosting statis seperti GitHub Pages tidak bisa mengirim header X-Frame-Options, jadi
  // aplikasinya sendiri yang menolak tampil di dalam bingkai situs lain.
  if (window.top !== window.self) {
    paint(host, html`<div class="boot"><a class="btn" href="${location.href}" target="_top">Buka PeopleHub</a></div>`);
    return;
  }
  if (!isConfigured) return openGate();

  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && app.me) setTimeout(openGate);
  });
  onChange(['notifications', 'leave_requests', 'overtime_requests', 'attendance_corrections', 'company_settings', 'work_schedules', 'holidays', 'posts'], refreshApp);

  // Kembali ke aplikasi setelah lama ditinggal (HP terkunci): segarkan jam dan data.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (app.me && hiddenAt && Date.now() - hiddenAt > 60000) {
      await loadApp().catch(console.error);
      reloadPage()?.catch(console.error);
    }
  });
  addEventListener('online', () => app.me && reloadPage()?.catch(console.error));

  document.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-href]');
    if (row && !event.target.closest('a, button, input, label') && !getSelection().toString()) location.hash = row.dataset.href;
  });

  const { data } = await db.auth.getSession();
  if (!data.session) return openGate();
  try {
    await openApp();
  } catch (error) {
    toastError(error);
    if (error.code === '42501' || error.code === 'PGRST301') await db.auth.signOut({ scope: 'local' });
    await openGate();
  }
}

boot();
