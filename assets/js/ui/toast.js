import { element, html } from '../core/dom.js';
import { icon } from './icon.js';

let host;

export function toast(message, { error = false } = {}) {
  host ??= document.body.appendChild(element('<div class="toasts" role="status" aria-live="polite"></div>'));
  const item = element(html`<div class="toast ${error && 'is-error'}">${icon(error ? 'alert' : 'check-circle')}<span>${message}</span></div>`);
  host.append(item);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(() => item.remove(), error ? 7000 : 3500);
}

// Pesan galat dari halaman sebelumnya tidak ikut terbawa ke halaman berikutnya
addEventListener('hashchange', () => host?.querySelectorAll('.is-error').forEach((item) => item.remove()));

export const toastError = (error) => {
  console.error(error);
  toast(error?.message || 'Terjadi kesalahan.', { error: true });
};
