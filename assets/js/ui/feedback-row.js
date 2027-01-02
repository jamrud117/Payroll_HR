// Potongan tampilan Kritik Dan Saran yang dipakai di daftar dan di percakapan

import { html } from '../core/dom.js';
import { dateShort } from '../core/format.js';
import { FEEDBACK_CATEGORY } from '../domain/status.js';
import { icon } from './icon.js';
import { panel, pill } from './parts.js';
import { pinText } from './pin.js';

const ICON = { kritik: 'critic', saran: 'idea' };

export const feedbackRow = (f) => html`<a class="post ${!f.read && 'is-new'}" href="#/saran/${f.id}">
  <span class="row-icon">${icon(ICON[f.category])}</span>
  <div><h3>${f.title}${f.pinned && html`<span class="pinned" title="${pinText(f)}">${icon('stick', 'icon-sm')}<span class="sr-only">${pinText(f)}</span></span>`}</h3>
    <p class="post-meta"><span>${FEEDBACK_CATEGORY[f.category]}</span><span>${dateShort(f.sent_on)}</span>${f.recipient && html`<span>Untuk ${f.recipient.name}</span>`}</p>
    <p class="post-text clip">${f.excerpt}</p>
    <p class="post-meta">${f.closed_by && pill('Selesai', 'hadir')}<span>${icon('chat', 'icon-sm')}${f.replies ? `${f.replies} balasan, terakhir ${dateShort(f.last_on)}` : 'Belum dibalas'}</span></p></div></a>`;

/** Janji anonimnya ditulis apa adanya, termasuk batasnya */
export const privacyPanel = (isReader) => panel('Siapa Yang Tahu', isReader
  ? html`<ul class="tips"><li>Nama pengirim tidak dikirim ke aplikasi, jadi tidak muncul di sini, di riwayat, maupun di cadangan data.</li><li>Yang terlihat hanya tanggalnya, tanpa jam.</li><li>Nama dan jabatan Anda selalu tertulis di setiap balasan.</li></ul>`
  : html`<ul class="tips"><li>HR tidak melihat nama Anda, hanya isi tulisan dan tanggalnya.</li><li>HR yang membalas selalu tertulis namanya.</li><li>Karyawan lain tidak bisa membukanya.</li><li>Isi tulisan bisa saja menunjukkan siapa Anda, jadi hindari menyebut kejadian yang hanya Anda ketahui.</li></ul>
    <p style="margin-top:1rem">Hanya pemegang akun database Supabase yang secara teknis bisa menelusurinya, di luar aplikasi ini.</p>`);
