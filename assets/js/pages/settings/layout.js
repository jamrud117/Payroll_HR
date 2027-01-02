// Bingkai yang sama untuk semua bagian Pengaturan: daftar bagian di kiri, isinya di kanan

import { $, html } from '../../core/dom.js';
import { pageHead } from '../../ui/parts.js';

const SECTIONS = [
  ['perusahaan', 'Perusahaan Dan Lokasi'], ['logo', 'Logo Dan Nama'], ['struktur', 'Struktur Organisasi'], ['jam-kerja', 'Jam Kerja'], ['libur', 'Hari Libur'],
  ['cuti', 'Cuti Dan Izin'], ['persetujuan', 'Template Persetujuan'], ['penggajian', 'Aturan Penggajian'], ['riwayat', 'Riwayat Perubahan'], ['cadangan', 'Cadangan Data'],
];

export const settingsPage = (key, definition) => ({
  ...definition,
  view: (data, ctx, parts) => html`<div class="split">
    <div class="split-nav">${pageHead('Pengaturan')}
      <nav class="subnav" aria-label="Bagian Pengaturan">${SECTIONS.map(([k, label]) => html`<a href="#/pengaturan/${k}" ${k === key && html`aria-current="page"`}>${label}</a>`)}</nav></div>
    <div class="split-main">${definition.view(data, ctx, parts)}</div>
  </div>`,
  ready(root, data, ctx) {
    // Di HP daftar bagian digulir ke samping; pastikan bagian yang aktif terlihat
    $('.subnav [aria-current]', root).scrollIntoView({ inline: 'center', block: 'nearest' });
    return definition.ready?.(root, data, ctx);
  },
});
