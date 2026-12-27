// Foto dan PDF di Informasi: pemilihan di form, lalu tampilannya di tulisan dan komentar.
// Satu file = { path, name, size }. Yang baru dipilih membawa { file, url } sampai diunggah.

import { $, $$, html } from '../core/dom.js';
import { fileSize } from '../core/format.js';
import { ACCEPT, fileProblem, knownUrl, prepareUrls, removeFiles, upload } from '../services/files.js';
import { openDialog } from './dialog.js';
import { icon } from './icon.js';
import { toast } from './toast.js';

const MAX = 5;
const isPhoto = (f) => (f.file ? f.file.type.startsWith('image/') : !f.path.endsWith('.pdf'));
const keyOf = (f) => f.path ?? f.url;
const urlOf = (f) => f.url || knownUrl(f.path);

// Di form ------------------------------------------------------------------------------------------------

export const fileInput = html`<input type="file" multiple accept="${ACCEPT}" data-change="tambahFile">`;

/** Tambahkan pilihan ke daftar. Yang tidak cocok dilewati, dan alasannya diberitahukan. */
export function addFiles(list, picked) {
  const next = [...list];
  for (const file of picked) {
    if (next.length >= MAX) {
      toast(`Paling banyak ${MAX} file.`, { error: true });
      break;
    }
    // Foto besar diperkecil saat diunggah, jadi yang diperiksa hanya jenisnya
    const photo = file.type.startsWith('image/');
    const problem = fileProblem(photo ? { type: file.type, size: 0 } : file);
    if (problem) toast(`${file.name}: ${problem}`, { error: true });
    else next.push({ file, name: file.name, size: file.size, url: photo ? URL.createObjectURL(file) : '' });
  }
  return next;
}

const paper = html`<span class="file-thumb">${icon('file')}</span>`;
const release = (f) => f.url && URL.revokeObjectURL(f.url);

export function dropFile(list, index) {
  release(list[index]);
  return list.filter((f, i) => i !== index);
}

export const pickedFiles = (list) => list.length > 0 && html`<ul class="files">${list.map((f, i) => html`<li class="file">
  ${isPhoto(f) && urlOf(f) ? html`<img class="file-thumb" src="${urlOf(f)}" alt="">` : paper}<span><b>${f.name}</b><small>${fileSize(f.size)}</small></span>
  <button type="button" class="icon-btn" data-do="lepasFile" data-index="${i}" aria-label="Lepas ${f.name}">${icon('close')}</button></li>`)}</ul>`;

/** Unggah yang baru, lalu jalankan save(files). Bila gagal di tengah jalan, yang terlanjur naik dihapus lagi. */
export async function saveWithFiles(folder, list, save) {
  const fresh = [];
  try {
    const files = [];
    for (const { file, path, name, size } of list) {
      if (!file) files.push({ path, name, size });
      else {
        const sent = await upload(folder, file);
        fresh.push(sent.path);
        files.push({ ...sent, name });
      }
    }
    const result = await save(files);
    list.forEach(release);
    return result;
  } catch (error) {
    if (fresh.length) await removeFiles(fresh).catch(console.error);
    throw error;
  }
}

// Di tulisan dan komentar -------------------------------------------------------------------------------------

/** Foto berjajar dan bisa diperbesar, PDF berupa baris yang tinggal dibuka */
export function fileView(files) {
  const photos = files.filter(isPhoto);
  const papers = files.filter((f) => !isPhoto(f));
  return html`${photos.length > 0 && html`<div class="photos ${photos.length === 1 && 'is-single'}">${photos.map((f) => html`<button type="button" data-do="foto" data-key="${keyOf(f)}" aria-label="Perbesar ${f.name}"><img alt="${f.name}" ${urlOf(f) && html`src="${urlOf(f)}"`}></button>`)}</div>`}
    ${papers.length > 0 && html`<div class="files">${papers.map((f) => html`<button type="button" class="file" data-do="dokumen" data-path="${f.path}" ${!f.path && 'disabled'}>${paper}<span><b>${f.name}</b><small>PDF, ${fileSize(f.size)}</small></span>${f.path && icon('open')}</button>`)}</div>`}`;
}

/** Minta tautan foto yang belum ada, lalu pasang di halaman */
export async function loadPhotos(root, files) {
  await prepareUrls(files.filter((f) => f.path && isPhoto(f)).map((f) => f.path));
  for (const img of $$('.photos img:not([src])', root)) {
    const url = knownUrl(img.parentElement.dataset.key);
    if (url) img.src = url;
  }
}

/** Perbesar satu foto tanpa meninggalkan halaman. Panah kiri dan kanan berpindah foto. */
export function openPhoto(files, key) {
  const photos = files.filter(isPhoto);
  let at = Math.max(0, photos.findIndex((f) => keyOf(f) === key));
  return openDialog(html`<img class="viewer" alt=""><div class="viewer-foot"><b data-name></b>
    ${photos.length > 1 && html`<button type="button" class="icon-btn" data-step="-1" aria-label="Foto Sebelumnya">${icon('left')}</button><button type="button" class="icon-btn" data-step="1" aria-label="Foto Berikutnya">${icon('right')}</button>`}
    <a class="icon-btn" data-open target="_blank" rel="noopener" aria-label="Buka Di Tab Baru">${icon('open')}</a><button type="button" class="icon-btn" data-close aria-label="Tutup" autofocus>${icon('close')}</button></div>`, {
    kind: 'photo',
    onOpen(box) {
      const show = (step) => {
        at = (at + step + photos.length) % photos.length;
        const f = photos[at];
        Object.assign($('.viewer', box), { src: urlOf(f), alt: f.name });
        $('[data-name]', box).textContent = photos.length > 1 ? `${at + 1} dari ${photos.length}. ${f.name}` : f.name;
        $('[data-open]', box).href = urlOf(f);
      };
      show(0);
      box.addEventListener('click', (event) => {
        const step = event.target.closest('[data-step]');
        if (step) show(+step.dataset.step);
      });
      box.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (step && photos.length > 1) show(step);
      });
    },
  });
}
