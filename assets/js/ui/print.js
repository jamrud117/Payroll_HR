// Cetakan. Isinya ditaruh di lembar A4 tersendiri yang tepinya diatur di print.css, jadi browser
// tidak punya tempat untuk menulis alamat web, judul, tanggal, dan nomor halaman di pinggir kertas.

import { $, html, paint } from '../core/dom.js';
import { app } from '../core/store.js';
import { brandUrl } from './brand.js';

const A4 = 112; // tinggi kertas dalam rem; saat dicetak 1rem = 10px
let own = false;

// Ctrl + P pada halaman biasa mencetak halaman itu, bukan cetakan terakhir yang masih tersimpan
addEventListener('beforeprint', () => { if (!own) paint($('#cetak'), ''); });

/** Kop: logo perusahaan bila sudah diunggah, nama, dan alamat. `side` tampil di kanan; draft = logo yang belum disimpan. */
export function letterhead(side, { company_name: name, company_address: address, logo_path: path, logo_wide: wide, draft } = app.settings) {
  const logo = draft ?? (path && brandUrl(path));
  return html`<header class="letterhead">${logo && html`<img class="${wide && 'is-wide'}" src="${logo}" alt="">`}
    <div class="letterhead-org"><b>${name}</b>${address && html`<p>${address}</p>`}</div><div class="letterhead-side">${side}</div></header>`;
}

/** Perkecil lembar yang isinya lebih panjang dari satu halaman */
function fit(sheet) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  for (let scale = 1; scale > 0.62 && sheet.scrollHeight / rem > A4; scale -= 0.02) sheet.style.setProperty('--fit', scale - 0.02);
}

async function send(area, title) {
  const images = Promise.allSettled([...area.querySelectorAll('img')].map((img) => img.decode()));
  await Promise.race([images, new Promise((done) => { setTimeout(done, 5000); })]);
  area.classList.add('is-measured');
  area.querySelectorAll('.sheet.is-page').forEach(fit);
  area.classList.remove('is-measured');

  const before = document.title;
  document.title = title; // menjadi nama file saat disimpan sebagai PDF
  own = true;
  addEventListener('afterprint', () => {
    own = false;
    document.title = before;
  }, { once: true });
  print();
}

/** Cetak lembar yang masing-masing satu halaman, misalnya slip gaji */
export function printPages(pages, title) {
  const area = $('#cetak');
  paint(area, pages.map((content) => html`<section class="sheet is-page">${content}</section>`));
  return send(area, title);
}

/**
 * Cetak satu dokumen yang boleh bersambung ke halaman berikutnya.
 * Kepala dan kaki tabel diulang browser di setiap halaman, jadi dipakai sebagai jarak tepi atas dan bawah.
 */
export function printDocument(content, title, { wide = false } = {}) {
  const area = $('#cetak');
  paint(area, html`<table class="sheet is-flow ${wide && 'is-wide'}"><thead><tr><td></td></tr></thead><tbody><tr><td>${content}</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>`);
  return send(area, title);
}
