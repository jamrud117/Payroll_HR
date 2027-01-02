// Kerangka halaman. Setiap halaman adalah objek sederhana:
//   tables  : tabel yang perubahannya membuat halaman memuat ulang sendiri (realtime). Hanya untuk halaman baca:
//             halaman seperti itu boleh digambar ulang kapan saja, jadi data terakhirnya langsung ditampilkan saat
//             dibuka lagi. Boleh kosong. Halaman berisi form tidak memakainya supaya ketikan tidak pernah hilang.
//   load    : ambil data            view  : tulis HTML dari data
//   parts   : bagian yang bisa digambar ulang sendiri, misalnya daftar saat pencarian diketik
//   actions : dipanggil oleh data-do (klik / submit), data-change, dan data-input
//   ready   : dijalankan setelah halaman tergambar; boleh mengembalikan fungsi beres-beres

import { writeCount } from './api.js';
import { today } from './clock.js';
import { debounce, html, paint } from './dom.js';
import { onChange } from './live.js';
import { app } from './store.js';
import { toastError } from '../ui/toast.js';

const KEEP = 10 * 60000; // data lebih tua dari ini tidak ditampilkan lagi
const WARM = 3000; // data yang baru saja disiapkan langsung dipakai tanpa diambil lagi
const PAGES = 50; // banyaknya halaman yang diingat
const PATIENCE = 200; // selama ini halaman sebelumnya dibiarkan tampil, baru diganti kerangka kosong

/** Per alamat: pilihan pemakai (state), data terakhir (last), dan data yang sedang disiapkan (warm) */
const memory = new Map();
function spotOf(path) {
  const spot = memory.get(path) ?? { state: {} };
  memory.delete(path); // yang terakhir dipakai pindah ke belakang, yang paling lama dilupakan
  memory.set(path, spot);
  if (memory.size > PAGES) memory.delete(memory.keys().next().value);
  return spot;
}
/** Penyaring di alamat sebagai teks, tanpa yang kosong */
export const keyOf = (query) => new URLSearchParams(Object.entries(query).filter(([, value]) => value != null && value !== '')).toString();
/** Masih layak ditampilkan: alamatnya sama persis dan belum ada yang disimpan sejak itu */
const valid = (entry, query) => entry?.key === keyOf(query) && entry.writes === writeCount();
/** Dipanggil saat keluar, supaya pemakai berikutnya di perangkat yang sama tidak melihat data yang tadi */
export const forgetPages = () => memory.clear();

const SKELETON = html`<div class="skeleton" aria-busy="true" aria-label="Memuat"><i style="width:38%;height:3rem"></i><i style="width:62%"></i><i style="height:12rem;margin-top:1.4rem"></i><i></i><i style="width:86%"></i><i style="width:72%"></i></div>`;

/** Ambil data halaman yang hampir pasti dibuka, misalnya saat menunya ditunjuk. Hanya untuk halaman baca. */
export function warmPage(definition, { path, params, query }) {
  const spot = spotOf(path);
  if (!definition.tables || spot.warm) return;
  const warm = { key: keyOf(query), writes: writeCount(), data: Promise.resolve().then(() => definition.load({ path, params, query, state: spot.state })) };
  warm.data.catch(() => { spot.warm = null; }); // gagal di sini berarti diambil lagi saat halamannya dibuka
  spot.warm = warm;
  setTimeout(() => { if (spot.warm === warm) spot.warm = null; }, WARM);
}

/** Apakah dua data sama isinya? Bila ya, halaman tidak perlu digambar ulang. */
function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || a.constructor !== b.constructor) return false;
  if (a instanceof Map) return a.size === b.size && [...a].every(([key, value]) => same(value, b.get(key)));
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => same(a[key], b[key]));
}

/** Judul atau pilihan yang sedang dipakai lewat keyboard tetap terpilih setelah tempatnya digambar ulang */
function keepFocus(scope, redraw) {
  const el = scope.contains(document.activeElement) && document.activeElement.matches('h1, select, [type="checkbox"], [type="radio"]') ? document.activeElement : null;
  redraw();
  if (el?.matches('h1')) scope.querySelector('h1')?.focus({ preventScroll: true });
  else if (el?.name) [...scope.querySelectorAll(`[name="${CSS.escape(el.name)}"]`)].find((x) => x.tagName === 'SELECT' || x.value === el.value)?.focus({ preventScroll: true });
}

/** attach: pasang root ke layar. Dipanggil sekali, saat isinya siap atau saat menunggu sudah terasa lama. */
export function mountPage(definition, root, ctx, attach) {
  const spot = spotOf(ctx.path);
  const warm = valid(spot.warm, ctx.query) ? spot.warm.data : null;
  spot.warm = null;
  let alive = true;
  let tidy = null;
  let started = 0;
  let drawn = 0;
  let touched = false;
  ctx.state = spot.state;
  ctx.root = root;

  const wrapPart = (name) => html`<div data-part="${name}">${definition.parts[name](ctx.data, ctx)}</div>`;

  ctx.draw = () => {
    if (!root.isConnected) attach();
    tidy?.();
    const parts = Object.fromEntries(Object.keys(definition.parts ?? {}).map((name) => [name, wrapPart(name)]));
    keepFocus(root, () => {
      paint(root, definition.view(ctx.data, ctx, parts));
      const after = definition.ready?.(root, ctx.data, ctx);
      tidy = typeof after === 'function' ? after : null;
    });
  };

  ctx.part = (name) => {
    const box = root.querySelector(`[data-part="${name}"]`);
    keepFocus(box, () => paint(box, definition.parts[name](ctx.data, ctx)));
  };

  /** quiet: isi yang sedang tampil tidak diredupkan. from: data yang sudah lebih dulu diminta. */
  ctx.reload = async ({ quiet = false, from } = {}) => {
    const turn = ++started;
    const shown = ctx.data;
    const before = { key: keyOf(ctx.query), stamp: app.stamp, writes: writeCount() };
    root.setAttribute('aria-busy', 'true');
    root.classList.toggle('is-loading', !quiet);
    try {
      const data = await (from ?? definition.load?.(ctx)) ?? {};
      if (definition.tables && turn === started) spot.last = { key: before.key, writes: before.writes, data, day: today(), at: Date.now() };
      if (!alive || turn < drawn) return; // jawaban lama yang datang belakangan tidak menimpa yang baru
      drawn = turn;
      if (quiet && shown && ctx.data === shown) {
        if (typing()) {
          refresh(); // digambar nanti, setelah selesai mengetik
          return;
        }
        if (app.stamp === before.stamp && same(shown, data)) return;
      }
      ctx.data = data;
      ctx.draw();
    } finally {
      if (turn === started) {
        root.classList.remove('is-loading');
        root.removeAttribute('aria-busy');
      }
    }
  };

  listen(definition.actions ?? {}, root, ctx);
  root.addEventListener('input', () => { touched = true; });

  // Data berubah di perangkat lain: muat ulang, tapi jangan mengganggu yang sedang mengetik.
  const typing = () => document.querySelector('dialog[open]') || (root.contains(document.activeElement) && document.activeElement.matches('input:not([type="checkbox"]), textarea, select'));
  const refresh = debounce(() => {
    if (!alive) return;
    if (typing()) refresh();
    else ctx.reload({ quiet: true }).catch(console.error);
  }, 700);
  const unsubscribe = definition.tables ? onChange(definition.tables, refresh) : null;

  // Pernah dibuka dan belum ada yang disimpan sejak itu: tampilkan dulu, yang terbaru menyusul di belakang layar.
  const recent = valid(spot.last, ctx.query) && spot.last.day === today() && Date.now() - spot.last.at < KEEP;
  if (recent) {
    ctx.data = spot.last.data;
    ctx.draw();
  }
  const slow = setTimeout(() => {
    if (ctx.data || !alive) return;
    attach();
    paint(root, SKELETON);
  }, PATIENCE);
  const fresh = ctx.reload({ quiet: recent, from: warm }).finally(() => clearTimeout(slow));
  if (recent) fresh.catch(toastError);

  return {
    first: recent ? Promise.resolve() : fresh,
    /** Muat ulang dari luar, misalnya setelah HP lama terkunci. Form yang sudah mulai diisi dibiarkan. */
    reload: () => (definition.tables || !touched ? ctx.reload({ quiet: true }) : Promise.resolve()),
    destroy() {
      alive = false;
      tidy?.();
      unsubscribe?.();
    },
  };
}

function listen(actions, root, ctx) {
  const bind = (type, selector, attribute) => root.addEventListener(type, (event) => {
    const el = event.target.closest(selector);
    const action = el && actions[el.dataset[attribute]];
    if (!action) return;
    if (type === 'submit') event.preventDefault();
    invoke(action, el, ctx, event);
  });
  bind('click', '[data-do]:not(form)', 'do');
  bind('submit', 'form[data-do]', 'do');
  bind('change', '[data-change]', 'change');
  bind('input', '[data-input]', 'input');
}

async function invoke(action, el, ctx, event) {
  const button = event.type === 'submit' ? event.submitter ?? el.querySelector('.btn:not([type="button"])') : el.closest('.btn');
  if (button?.getAttribute('aria-busy') === 'true') return;
  try {
    const result = action(el, ctx, event);
    if (result instanceof Promise) {
      button?.setAttribute('aria-busy', 'true');
      await result;
    }
  } catch (error) {
    toastError(error);
  } finally {
    button?.removeAttribute('aria-busy');
  }
}
