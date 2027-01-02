// Panduan: hanya untuk Super Admin

import { html } from '../../core/dom.js';

export default {
  title: 'Sebagai Super Admin',
  topics: [
    ['alur', 'Menyusun Template Persetujuan', () => html`<p>Buka <b>Pengaturan, Template Persetujuan</b>. Satu template menentukan siapa yang menyetujui jenis pengajuan tertentu, misalnya izin dan cuti bagian Management.</p>
      <ol><li>Tekan <b>Tambah Template</b>, beri nama, lalu pilih jenis pengajuannya.</li><li>Pilih berlaku untuk siapa: semua karyawan, unit, peran, atau orang tertentu. Template untuk divisi berlaku juga di departemen dan seksinya.</li><li>Susun tahapnya. Tiap tahap bisa berisi Atasan Langsung, atasan seksi, departemen, atau divisi, HR, Super Admin, atau orang yang Anda pilih, dan bisa cukup salah satu atau harus semuanya.</li><li>Periksa hasilnya di <b>Cek Alur</b>.</li></ol>
      <p><b>Atasan Langsung</b> adalah yang terdekat: seksi, lalu departemen, lalu divisi. Pengajuan atasan diputuskan atasan di atasnya. Bila beberapa template cocok, yang dipakai yang paling khusus. Tahap yang orangnya tidak ada dilewati, dan bila semuanya kosong HR yang memutuskan. Pengajuan yang sudah terkirim tetap memakai alur lamanya.</p>`],
    ['peran', 'Mengangkat HR Dan Super Admin', () => html`<p>Buka halaman karyawan, tekan <b>Ubah Data</b>, lalu pilih <b>Peran Di Aplikasi</b>. Hanya Super Admin yang melihat pilihan HR dan Super Admin. Sebaiknya ada dua Super Admin, supaya salah satunya bisa menolong saat yang lain kehilangan akses.</p>`],
    ['wakil', 'Memutuskan Mewakili Orang Lain', () => html`<p>Bila yang seharusnya menyetujui berhalangan, buka pengajuannya lalu setujui atau tolak dari sana. Di jejak persetujuan tertulis nama Anda dan siapa yang Anda wakili.</p>`],
  ],
};
