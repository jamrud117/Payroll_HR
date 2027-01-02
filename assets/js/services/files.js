// Unggah dan buka file. Foto dari kamera HP diperkecil dulu supaya cepat dan hemat ruang.

import { AppError, db, run } from '../core/api.js';

const BUCKET = 'lampiran';
const MAX_BYTES = 5 * 1024 * 1024;
export const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

async function shrink(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84));
}

/** Alasan sebuah file tidak bisa dipakai, atau teks kosong bila bisa */
export function fileProblem(file) {
  if (!ACCEPT.split(',').includes(file.type)) return 'Jenis file tidak didukung. Pakai foto (JPG, PNG, WebP) atau PDF.';
  return file.size > MAX_BYTES ? 'Ukuran file terlalu besar. Maksimal 5 MB.' : '';
}

/** Simpan file ke folder karyawan, kembalikan alamatnya di penyimpanan */
export async function upload(folder, file) {
  const body = file.type.startsWith('image/') && file.size > 400 * 1024 ? await shrink(file).catch(() => null) ?? file : file;
  const problem = fileProblem(body);
  if (problem) throw new AppError(problem);
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[body.type];
  const path = `${folder}/${crypto.randomUUID()}.${extension}`;
  await run(db.storage.from(BUCKET).upload(path, body, { contentType: body.type }));
  return { path, size: body.size };
}

// Tautan ke file privat berlaku satu jam, jadi disimpan supaya foto yang sama tidak diminta berulang
const LIFETIME = 3600;
const links = new Map();

/** Tautan yang masih berlaku, atau teks kosong bila belum pernah diminta */
export const knownUrl = (path) => (links.get(path)?.until > Date.now() ? links.get(path).url : '');

/** Siapkan tautan untuk banyak file sekaligus */
export async function prepareUrls(paths) {
  const missing = paths.filter((path) => !knownUrl(path));
  if (!missing.length) return;
  const until = Date.now() + (LIFETIME - 300) * 1000;
  const rows = await run(db.storage.from(BUCKET).createSignedUrls(missing, LIFETIME), true);
  for (const { path, signedUrl: url } of rows) if (url) links.set(path, { url, until });
}

/** Buka file privat di tab baru */
export async function openFile(path) {
  const tab = window.open('', '_blank'); // dibuka sebelum menunggu server, supaya tidak dianggap pop-up iklan
  if (tab) tab.opener = null;
  try {
    await prepareUrls([path]);
    const url = knownUrl(path);
    if (!url) throw new AppError('File ini sudah tidak ada.');
    if (tab) tab.location = url;
    else location.assign(url);
  } catch (error) {
    tab?.close();
    throw error;
  }
}

export const removeFiles = (paths) => run(db.storage.from(BUCKET).remove(paths));
