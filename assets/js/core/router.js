// Navigasi memakai alamat #/..., jadi aplikasi bisa dihosting di mana saja tanpa pengaturan server

import { app } from './store.js';
import { mountPage } from './page.js';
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
  current?.destroy();
  current = null;
}

export const reloadPage = () => current?.reload();

async function open() {
  const { path, query } = parse();
  const found = match(path);
  if (!found || (found.route.roles && !found.route.roles.includes(app.me.role))) {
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
      const text = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString();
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
  container.replaceChildren(root);
  scrollTo(0, 0);
  document.title = `${route.title} - PeopleHub`;
  onNavigate(route, path);
  current = mountPage(module.default, root, ctx);
  try {
    await current.first;
    $('h1', root)?.focus({ preventScroll: true });
  } catch (error) {
    toastError(error);
    paint(root, html`<div class="empty"><b>Halaman Ini Belum Bisa Dibuka</b><p>${error.message}</p><button class="btn btn-quiet" type="button">Coba Lagi</button></div>`);
    $('button', root).addEventListener('click', open);
  }
}
