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

/** Simpan file ke folder karyawan, kembalikan alamatnya di penyimpanan */
export async function upload(folder, file) {
  let body = file;
  if (file.type.startsWith('image/') && file.size > 400 * 1024) {
    body = await shrink(file).catch(() => null) ?? file;
  }
  if (!ACCEPT.split(',').includes(body.type)) throw new AppError('Jenis file tidak didukung. Pakai foto (JPG, PNG, WebP) atau PDF.');
  if (body.size > MAX_BYTES) throw new AppError('Ukuran file terlalu besar. Maksimal 5 MB.');
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[body.type];
  const path = `${folder}/${crypto.randomUUID()}.${extension}`;
  await run(db.storage.from(BUCKET).upload(path, body, { contentType: body.type }));
  return { path, size: body.size };
}

/** Buka file privat di tab baru lewat tautan sementara */
export async function openFile(path) {
  const tab = window.open('', '_blank'); // dibuka sebelum menunggu server, supaya tidak dianggap pop-up iklan
  if (tab) tab.opener = null;
  try {
    const { signedUrl } = await run(db.storage.from(BUCKET).createSignedUrl(path, 300));
    if (tab) tab.location = signedUrl;
    else location.assign(signedUrl);
  } catch (error) {
    tab?.close();
    throw error;
  }
}

export const removeFile = (path) => run(db.storage.from(BUCKET).remove([path]));
