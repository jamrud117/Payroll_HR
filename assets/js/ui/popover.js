// Pop-up yang menempel pada tombolnya: menu, notifikasi, dan penjelasan "?"

import { $$, element, html } from '../core/dom.js';

let open = null;

function closePop() {
  if (!open) return;
  open.anchor.setAttribute('aria-expanded', 'false');
  open.box.remove();
  open = null;
}

export function openPop(anchor, content, { type = 'menu', align = 'end' } = {}) {
  const same = open?.anchor === anchor;
  closePop();
  if (same) return null;
  const box = element(html`<div class="pop pop-${type}">${content}</div>`);
  // Di dalam <dialog>, pop-up harus ikut di dialognya supaya tidak tertutup.
  (anchor.closest('dialog') ?? document.body).append(box);
  anchor.setAttribute('aria-expanded', 'true');
  open = { anchor, box, align };
  place();
  return box;
}

/** Letakkan pop-up di dekat tombolnya. Tombol yang sudah tidak terlihat ikut menutup pop-upnya. */
function place() {
  if (!open) return;
  const { anchor, box, align } = open;
  const a = anchor.getBoundingClientRect();
  if (!anchor.isConnected || a.bottom < 0 || a.top > innerHeight) {
    closePop();
    return;
  }
  const { offsetWidth: w, offsetHeight: h } = box;
  const x = align === 'end' ? a.right - w : a.left - 12;
  const below = a.bottom + 6 + h <= innerHeight || a.top < h + 12;
  box.style.left = `${Math.max(10, Math.min(x, innerWidth - w - 10))}px`;
  box.style.top = `${below ? a.bottom + 6 : a.top - h - 6}px`;
}

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-help]');
  if (trigger) {
    event.preventDefault();
    event.stopPropagation();
    openPop(trigger, trigger.dataset.help, { type: 'help', align: 'start' });
    return;
  }
  if (open && !open.box.contains(event.target) && !open.anchor.contains(event.target)) closePop();
  else if (open && event.target.closest('.pop-menu a, .pop-menu button, .note')) setTimeout(closePop);
}, true);

document.addEventListener('keydown', (event) => {
  if (!open) return;
  if (event.key === 'Escape') {
    event.stopPropagation();
    open.anchor.focus();
    closePop();
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const items = $$('a, button', open.box);
    if (!items.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  }
}, true);

addEventListener('hashchange', closePop);
addEventListener('resize', place);
document.addEventListener('scroll', (event) => {
  if (open && !open.box.contains(event.target)) place();
}, true);
