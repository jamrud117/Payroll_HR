import { html, raw } from '../core/dom.js';

const SPRITE = new URL('../../img/icons.svg', import.meta.url).pathname;

export const icon = (name, extra = '') => raw(`<svg class="icon ${extra}" aria-hidden="true"><use href="${SPRITE}#${name}"></use></svg>`);

/** Tombol "?" yang membuka penjelasan panjang, supaya halaman tetap ringkas */
export const help = (text, label = 'Penjelasan') => html`<button type="button" class="help" data-help="${text}" aria-label="${label}" aria-expanded="false">?</button>`;
