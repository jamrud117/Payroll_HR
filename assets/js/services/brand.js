// Mengolah logo di browser sebelum disimpan: buang latar putih, potong tepi kosong, jadikan PNG,
// dan siapkan ikon persegi untuk tab browser.

import { db, run } from '../core/api.js';
import { decimal, fileSize } from '../core/format.js';
import { app } from '../core/store.js';
import { saveSettings } from './settings.js';

const BUCKET = 'merek';
const TYPES = { 'image/png': 'PNG', 'image/svg+xml': 'SVG', 'image/webp': 'WebP', 'image/jpeg': 'JPG' };
const MAX_BYTES = 5 * 1024 * 1024;
const LONGEST = 1600; // cukup tajam untuk layar mana pun, dan tetap cepat diolah
const SQUARE = 1.6; // sampai perbandingan ini logo dianggap persegi
const WIDEST = 6;
export const LOGO_ACCEPT = Object.keys(TYPES).join(',');

const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
const penOf = (canvas) => canvas.getContext('2d', { willReadFrequently: true });

/** Ukuran asli gambar, atau null bila tidak terbaca. SVG memakai viewBox-nya dan digambar besar supaya tajam. */
async function open(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    let { naturalWidth: width, naturalHeight: height } = image;
    const vector = file.type === 'image/svg+xml';
    if (vector) {
      const box = new DOMParser().parseFromString(await file.text(), 'image/svg+xml').documentElement.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
      if (box?.[2] > 0 && box[3] > 0) [, , width, height] = box;
    }
    const scale = (vector ? LONGEST : Math.min(LONGEST, Math.max(width, height))) / Math.max(width, height);
    const canvas = canvasOf(width * scale, height * scale);
    penOf(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, width, height, vector };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const distance = (d, i, [r, g, b]) => Math.max(Math.abs(d[i] - r), Math.abs(d[i + 1] - g), Math.abs(d[i + 2] - b));

/** Warna latar polos di keempat sudut, atau null bila sudutnya sudah transparan atau warnanya berbeda-beda */
function backdrop({ data: d, width: w, height: h }) {
  const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((p) => p * 4);
  const color = [...d.slice(corners[0], corners[0] + 3)];
  return corners.every((i) => d[i + 3] > 250 && distance(d, i, color) < 12) ? color : null;
}

/** Jadikan latar polos transparan, mulai dari tepi, jadi warna yang sama di dalam logo tidak ikut hilang */
function clearBackdrop({ data: d, width: w, height: h }, color) {
  const seen = new Uint8Array(w * h);
  const queue = [];
  const visit = (p) => {
    if (seen[p]) return;
    seen[p] = 1;
    const far = distance(d, p * 4, color);
    if (far < 26) queue.push(p);
    // Piksel peralihan di tepi logo dibuat setengah tembus supaya tidak bergerigi
    d[p * 4 + 3] = far < 26 ? 0 : Math.min(d[p * 4 + 3], Math.round(Math.min(1, far / 110) * 255));
  };
  for (let x = 0; x < w; x++) [x, (h - 1) * w + x].forEach(visit);
  for (let y = 0; y < h; y++) [y * w, y * w + w - 1].forEach(visit);
  while (queue.length) {
    const p = queue.pop();
    const x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < (h - 1) * w) visit(p + w);
  }
}

/** Batas isi yang terlihat, dan kecerahan rata-ratanya (0 hitam, 1 putih) */
function measure({ data: d, width: w, height: h }) {
  let [left, top, right, bottom, light, weight] = [w, h, -1, -1, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const alpha = d[i + 3];
      if (alpha < 12) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]].map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      light += alpha * (0.2126 * r + 0.7152 * g + 0.0722 * b);
      weight += alpha;
    }
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1, light: weight ? light / weight : 1 };
}

/** Salin bagian gambar ke kanvas baru, utuh dan di tengah */
function place(source, { left, top, width, height }, outWidth, outHeight, padding = 0) {
  const canvas = canvasOf(outWidth, outHeight);
  const scale = Math.min((outWidth - padding * 2) / width, (outHeight - padding * 2) / height);
  const pen = penOf(canvas);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(source, left, top, width, height, (outWidth - width * scale) / 2, (outHeight - height * scale) / 2, width * scale, height * scale);
  return canvas;
}

const toBlob = (canvas) => new Promise((done) => { canvas.toBlob(done, 'image/png'); });

/**
 * Olah satu file menjadi logo siap pakai.
 * @returns { checks: [[lolos, syarat, keterangan]], ok, logo, icon, wide } logo dan icon berupa Blob PNG.
 *   ok = bisa dipakai. Ukuran kecil dan warna terlalu terang hanya diperingatkan.
 */
export async function readLogo(file) {
  const known = file.type in TYPES;
  const image = known && file.size <= MAX_BYTES ? await open(file) : null;
  const first = [Boolean(image), 'Format', !known ? 'Jenis file ini tidak didukung' : image || file.size > MAX_BYTES ? `${TYPES[file.type]}, ${fileSize(file.size)}` : 'File ini tidak terbaca sebagai gambar, coba simpan ulang sebagai PNG'];
  if (!image) return { checks: [first], ok: false };

  const { canvas, width, height, vector } = image;
  const pen = penOf(canvas);
  const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
  const color = backdrop(pixels);
  if (color) {
    clearBackdrop(pixels, color);
    pen.putImageData(pixels, 0, 0);
  }
  const box = measure(pixels);
  if (box.width < 2 || box.height < 2) return { checks: [first, [false, 'Isi', 'Gambarnya kosong']], ok: false };

  const ratio = box.width / box.height;
  const wide = ratio > SQUARE;
  const scale = vector ? 10 : width / canvas.width;
  const sharp = vector || (wide ? box.height * scale >= 96 : Math.max(box.width, box.height) * scale >= 200);
  const shaped = ratio <= WIDEST && ratio >= 0.4;
  const contrast = (0.873 + 0.05) / (box.light + 0.05); // 0.873 = kecerahan latar menu
  const logo = wide ? place(canvas, box, 240 * ratio, 240) : place(canvas, box, 512, 512, 8);
  // Logo memanjang biasanya diawali simbol, jadi ikonnya diambil dari bagian kirinya
  const mark = wide ? { ...box, width: box.height } : box;
  return {
    checks: [
      first,
      [sharp, 'Ukuran', vector ? 'SVG, tajam di ukuran berapa pun' : `${width} x ${height} piksel${sharp ? '' : ', akan tampak buram'}`],
      [shaped, 'Bentuk', !shaped ? `Terlalu ${ratio > 1 ? 'memanjang, pakai simbolnya saja' : 'tinggi'}` : wide ? `Memanjang, lebar ${decimal(ratio.toFixed(1))} kali tinggi` : 'Persegi'],
      [true, 'Latar', color ? 'Polos, sudah dibuat transparan' : 'Transparan'],
      [contrast >= 1.5, 'Warna', contrast >= 1.5 ? 'Terbaca di latar terang' : 'Terlalu terang untuk menu dan slip yang berlatar putih'],
    ],
    ok: shaped,
    wide,
    logo: await toBlob(logo),
    icon: await toBlob(place(canvas, mark, 192, 192, 4)),
  };
}

async function put(name, blob) {
  const path = `${name}-${Date.now()}.png`;
  await run(db.storage.from(BUCKET).upload(path, blob, { contentType: 'image/png', cacheControl: '31536000' }));
  return path;
}

/** Simpan nama dan logo. logo atau icon null berarti tidak diganti; file lama dihapus setelah yang baru terpasang. */
export async function saveBrand({ name, logo, icon, reset = false }) {
  const { logo_path: oldLogo, icon_path: oldIcon } = app.settings;
  const changes = { app_name: name };
  if (reset) Object.assign(changes, { logo_path: null, icon_path: null, logo_wide: false });
  if (logo) Object.assign(changes, { logo_path: await put('logo', logo.blob), logo_wide: logo.wide });
  if (icon) changes.icon_path = await put('ikon', icon);
  await saveSettings(changes);
  const stale = [[oldLogo, 'logo_path'], [oldIcon, 'icon_path']].filter(([path, key]) => path && key in changes).map(([path]) => path);
  if (stale.length) await run(db.storage.from(BUCKET).remove(stale)).catch(console.error);
}
