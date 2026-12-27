// Alat menulis HTML yang aman: semua nilai otomatis di-escape.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

class Html {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

function part(value) {
  if (value == null || value === false || value === true) return '';
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(part).join('');
  return String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

const ARIA = /aria-[a-z]+="$/;

/** Template HTML. Contoh: html`<b>${nama}</b>`. Nilai true/false/null dilewati, kecuali di atribut aria. */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += (typeof values[i] === 'boolean' && ARIA.test(strings[i]) ? values[i] : part(values[i])) + strings[i + 1];
  return new Html(out);
}

/** Tulisan pengguna: alamat web di dalamnya bisa diklik, selebihnya teks biasa */
export const withLinks = (text) => text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((piece, i) => (i % 2 ? html`<a href="${piece}" target="_blank" rel="noopener noreferrer">${piece}</a>` : piece));

/** Teks yang sudah pasti aman, misalnya potongan SVG tulisan sendiri */
export const raw = (text) => new Html(String(text));

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function paint(element, content) {
  element.innerHTML = part(content);
}

export function element(content) {
  const template = document.createElement('template');
  template.innerHTML = String(content).trim();
  return template.content.firstElementChild;
}

export function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}
