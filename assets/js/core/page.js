// Kerangka halaman. Setiap halaman adalah objek sederhana:
//   tables  : tabel yang perubahannya membuat halaman memuat ulang sendiri (realtime)
//   load    : ambil data            view  : tulis HTML dari data
//   parts   : bagian yang bisa digambar ulang sendiri, misalnya daftar saat pencarian diketik
//   actions : dipanggil oleh data-do (klik / submit), data-change, dan data-input
//   ready   : dijalankan setelah halaman tergambar; boleh mengembalikan fungsi beres-beres

import { debounce, html, paint } from './dom.js';
import { onChange } from './live.js';
import { toastError } from '../ui/toast.js';

const memory = new Map();

const SKELETON = html`<div class="skeleton" aria-busy="true" aria-label="Memuat"><i style="width:38%;height:3rem"></i><i style="width:62%"></i><i style="height:12rem;margin-top:1.4rem"></i><i></i><i style="width:86%"></i><i style="width:72%"></i></div>`;

export function mountPage(definition, root, ctx) {
  let alive = true;
  let tidy = null;
  let started = 0;
  let drawn = 0;
  if (!memory.has(ctx.path)) memory.set(ctx.path, {});
  ctx.state = memory.get(ctx.path);
  ctx.root = root;

  const wrapPart = (name) => html`<div data-part="${name}">${definition.parts[name](ctx.data, ctx)}</div>`;

  ctx.draw = () => {
    tidy?.();
    const parts = Object.fromEntries(Object.keys(definition.parts ?? {}).map((name) => [name, wrapPart(name)]));
    paint(root, definition.view(ctx.data, ctx, parts));
    const after = definition.ready?.(root, ctx.data, ctx);
    tidy = typeof after === 'function' ? after : null;
  };

  ctx.part = (name) => paint(root.querySelector(`[data-part="${name}"]`), definition.parts[name](ctx.data, ctx));

  ctx.reload = async () => {
    const turn = ++started;
    root.classList.add('is-loading');
    try {
      const data = await definition.load?.(ctx);
      if (!alive || turn < drawn) return; // jawaban lama yang datang belakangan tidak menimpa yang baru
      drawn = turn;
      ctx.data = data ?? {};
      ctx.draw();
    } finally {
      if (turn === started) root.classList.remove('is-loading');
    }
  };

  listen(definition.actions ?? {}, root, ctx);

  // Data berubah di perangkat lain: muat ulang, tapi jangan mengganggu yang sedang mengetik.
  const refresh = debounce(() => {
    if (!alive) return;
    const typing = document.querySelector('dialog[open]') || (root.contains(document.activeElement) && document.activeElement.matches('input:not([type="checkbox"]), textarea, select'));
    if (typing) refresh();
    else ctx.reload().catch(console.error);
  }, 700);
  const unsubscribe = definition.tables ? onChange(definition.tables, refresh) : null;

  const slow = setTimeout(() => { if (!ctx.data) paint(root, SKELETON); }, 140);
  const first = ctx.reload().finally(() => clearTimeout(slow));

  return {
    first,
    reload: () => ctx.reload(),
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
