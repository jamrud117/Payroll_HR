// Navigasi memakai alamat #/..., jadi aplikasi bisa dihosting di mana saja tanpa pengaturan server

import { allowed, app } from './store.js';
import { keyOf, mountPage, warmPage } from './page.js';
import { $, html, paint } from './dom.js';
import { ROUTES } from '../routes.js';
import { toastError } from '../ui/toast.js';

let current = null;
let container = null;
let onNavigate = () => {};

const go = (path) => {
  if (location.hash === `#${path}`) open();
  else location.hash = path;
};

export function parse(hash = location.hash) {
  const [path, search = ''] = (hash.replace(/^#/, '') || '/').split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(search)) };
}

function match(path) {
  let segments;
  try {
    segments = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null; // alamat dengan karakter rusak
  }
  for (const route of ROUTES) {
    const pattern = route.path.split('/').filter(Boolean);
    if (pattern.length !== segments.length) continue;
    const params = {};
    if (pattern.every((part, i) => (part[0] === ':' ? (params[part.slice(1)] = segments[i]) || true : part === segments[i]))) return { route, params };
  }
  return null;
}

export function startRouter(target, callback) {
  container = target;
  onNavigate = callback;
  addEventListener('hashchange', open);
  return open();
}

export function stopRouter() {
  removeEventListener('hashchange', open);
  open.token = null; // halaman yang masih diunduh batal dibuka
  current?.destroy();
  current = null;
}

/** Muat ulang halaman yang sedang terbuka. Form yang sudah mulai diisi dibiarkan. */
export const reloadPage = () => current?.reload() ?? Promise.resolve();

// Lebih cepat dari klik ------------------------------------------------------------------------------

/** Unduh file halaman yang akan dibuka sambil menunggu data pemakainya */
export const preloadPage = () => match(parse().path)?.route.page().catch(() => {});

/** Setelah aplikasi tampil, unduh sisa halaman untuk pemakai ini satu per satu saat browser senggang */
export function preloadAll() {
  if (navigator.connection?.saveData) return;
  const queue = ROUTES.filter(allowed);
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200)); // Safari belum punya
  const next = () => queue.shift()?.page().then(() => idle(next), () => {});
  idle(next);
}

/** Menu yang ditunjuk atau disentuh hampir pasti dibuka, jadi datanya disiapkan selagi jarinya masih di sana */
export function watchMenu() {
  let wait;
  document.addEventListener('pointerover', (event) => {
    const link = event.target.closest?.('a[data-nav]');
    clearTimeout(wait);
    if (link) wait = setTimeout(prepare, event.pointerType === 'mouse' ? 60 : 0, link.hash);
  });
}
async function prepare(hash) {
  const { path, query } = parse(hash);
  const found = match(path);
  if (!found || !allowed(found.route) || path === parse().path) return;
  const { default: definition } = await found.route.page();
  warmPage(definition, { path, query, params: found.params });
}

// Membuka halaman ------------------------------------------------------------------------------------

async function open() {
  const { path, query } = parse();
  const found = match(path);
  if (!found || !allowed(found.route)) {
    location.replace('#/beranda');
    return;
  }
  const { route, params } = found;
  const root = document.createElement('main');
  root.className = 'page';
  root.id = 'isi';
  const ctx = {
    path,
    params,
    query,
    go,
    /** Ubah penyaring di alamat tanpa membuka halaman baru */
    setQuery(changes) {
      Object.assign(query, changes);
      const text = keyOf(query);
      history.replaceState(null, '', `#${path}${text && `?${text}`}`);
      return ctx.reload();
    },
  };

  const token = Symbol(path);
  open.token = token;
  let module;
  try {
    module = await route.page();
  } catch (error) {
    // Versi baru sudah dipasang di server: muat ulang supaya file lama tidak tercampur.
    console.error(error);
    if (!sessionStorage.getItem('peoplehub-muat-ulang')) {
      sessionStorage.setItem('peoplehub-muat-ulang', '1');
      location.reload();
    }
    return;
  }
  if (open.token !== token) return;
  sessionStorage.removeItem('peoplehub-muat-ulang');

  current?.destroy();
  for (const old of container.children) old.inert = true; // masih terlihat sampai isi halaman baru siap
  document.title = `${route.title} - ${app.settings.app_name}`;
  onNavigate(route, path);
  const attach = () => {
    container.replaceChildren(root);
    scrollTo(0, 0);
  };
  current = mountPage(module.default, root, ctx, attach);
  try {
    await current.first;
    $('h1', root)?.focus({ preventScroll: true });
  } catch (error) {
    if (open.token !== token) return;
    toastError(error);
    attach();
    paint(root, html`<div class="empty"><h1 tabindex="-1">Halaman Ini Belum Bisa Dibuka</h1><p>${error.message}</p><button class="btn btn-quiet" type="button">Coba Lagi</button></div>`);
    $('button', root).addEventListener('click', open);
  }
}
