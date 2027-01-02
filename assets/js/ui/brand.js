// Logo dan nama aplikasi. Bawaannya PeopleHub, dan bisa diganti di Pengaturan, Logo Dan Nama.

import { html, paint } from '../core/dom.js';
import { SUPABASE_URL } from '../config.js';

const KEY = 'peoplehub-merek';
const NAME = 'PeopleHub';

/** Alamat publik file di bucket 'merek' */
export const brandUrl = (path) => `${SUPABASE_URL}/storage/v1/object/public/merek/${path}`;

/** Logo terakhir yang dipakai, supaya layar pembuka langsung menampilkannya sebelum data dimuat */
export function savedBrand() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

/** Pasang ikon tab dan logo layar pembuka */
export function applyBrand({ app_name = NAME, logo_path = null, icon_path = null, logo_wide = false }) {
  localStorage.setItem(KEY, JSON.stringify({ app_name, logo_path, icon_path, logo_wide }));
  const icon = document.querySelector('link[rel="icon"]');
  icon.type = icon_path ? 'image/png' : 'image/svg+xml';
  icon.href = icon_path ? brandUrl(icon_path) : 'assets/img/logo.svg';
  // Dipakai iPhone saat aplikasi ditambahkan ke layar utama
  document.querySelector('link[rel="apple-touch-icon"]').href = icon_path ? brandUrl(icon_path) : 'assets/img/icon-apple.png';
  const boot = document.querySelector('.boot img');
  if (boot && logo_path) boot.src = brandUrl(logo_path);
}

/**
 * Gambar logo beserta namanya. Logo memanjang biasanya sudah memuat nama, jadi nama aplikasinya tidak ditulis lagi.
 * @param dark bidangnya gelap: logo sendiri diberi alas putih supaya tetap terbaca
 * @param draft alamat logo yang belum disimpan, untuk pratinjau
 */
export function brandMark(element, { app_name: name = NAME, company_name: company = '', logo_path: path, logo_wide: wide }, { dark = false, draft } = {}) {
  const own = draft ?? (path && brandUrl(path));
  const alone = Boolean(own && wide);
  element.classList.toggle('is-wide', alone);
  element.classList.toggle('on-plate', Boolean(own && dark));
  const src = own || `assets/img/logo${dark ? '-light' : ''}.svg`;
  paint(element, html`<img src="${src}" alt="${alone ? name : ''}"><span>${!alone && html`<span class="brand-name">${name}</span>`}<span class="brand-org">${company}</span></span>`);
}
