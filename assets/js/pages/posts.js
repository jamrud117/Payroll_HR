// Informasi: pengumuman dan forum. Tulisan karyawan tampil setelah disetujui HR.

import { debounce, html } from '../core/dom.js';
import { app, isAdmin } from '../core/store.js';
import { POST_CATEGORY } from '../domain/status.js';
import { listPosts } from '../services/posts.js';
import { agendaPanel } from '../ui/agenda.js';
import { searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { board, empty, pageHead, panel } from '../ui/parts.js';
import { POST_ICON, postRow } from '../ui/post-row.js';
import { toastError } from '../ui/toast.js';

const STEP = 20;
const EMPTY = {
  pending: ['Tidak Ada Yang Menunggu', 'Tulisan karyawan yang butuh persetujuan muncul di sini.'],
  mine: ['Anda Belum Pernah Menulis', 'Tulisan Anda dan statusnya akan muncul di sini.'],
};
const STARTER = {
  libur: 'Jadwal libur, cuti bersama, atau kantor tetap masuk.',
  peraturan: 'Aturan jam kerja, seragam, atau prosedur baru.',
  acara: 'Kegiatan kantor, olahraga, atau undangan.',
  umum: 'Kabar lain yang perlu diketahui rekan kerja.',
};
const scopeOf = ({ tab }) => ({ antrean: 'pending', saya: 'mine' }[tab] ?? 'published');

export default {
  tables: ['posts', 'post_comments', 'notifications'],

  async load({ query, state }) {
    const scope = scopeOf(query);
    const [feed, mine] = await Promise.all([
      listPosts({ scope, category: query.kategori, search: state.q, limit: state.limit ?? STEP }),
      scope !== 'mine' && !isAdmin() ? listPosts({ scope: 'mine', limit: 5 }) : null,
    ]);
    return { scope, feed, mine };
  },

  view({ scope, mine }, { query, state }, parts) {
    const tabs = [['', 'Semua', 0], (isAdmin() || app.pendingPosts > 0) && ['antrean', 'Menunggu Persetujuan', app.pendingPosts], ['saya', 'Tulisan Saya', 0]].filter(Boolean);
    const waiting = mine?.rows.filter((p) => p.status !== 'published') ?? [];
    return board(html`
      ${pageHead('Informasi', { note: 'Kabar libur, peraturan, dan acara dari seluruh karyawan.', actions: html`<a class="btn" href="#/informasi/baru">${icon('plus')}Tulis Informasi</a>` })}
      <div class="tabs">${tabs.map(([key, label, n]) => html`<a href="#/informasi${key && `?tab=${key}`}" ${(query.tab ?? '') === key && html`aria-current="page"`}>${label}${n > 0 && html`<span class="count">${n}</span>`}</a>`)}</div>
      ${scope === 'published' && html`<div class="filters"><div class="chips">${[['', 'Semua Kategori'], ...Object.entries(POST_CATEGORY)].map(([key, label]) => html`<button type="button" class="chip" data-do="kategori" data-value="${key}" aria-pressed="${(query.kategori ?? '') === key}">${label}</button>`)}</div><span class="grow"></span>${searchBox({ value: state.q, placeholder: 'Cari Informasi', input: 'cari' })}</div>`}
      ${parts.list}`, html`
      ${waiting.length > 0 && panel('Tulisan Anda', html`<div class="feed is-single">${waiting.map((p) => postRow(p, { brief: true }))}</div>`, ['#/informasi?tab=saya', 'Lihat Semua'])}
      ${panel('Cara Menulis', html`<p>${isAdmin() ? 'Tulisan HR langsung tampil dan semua karyawan mendapat pemberitahuan. Tulisan karyawan menunggu keputusan Anda di Menunggu Persetujuan.' : 'Semua orang boleh menulis. HR membacanya dulu, dan tulisannya tampil untuk semua karyawan setelah disetujui.'}</p><p>Komentar langsung tampil tanpa menunggu.</p>`)}
      ${agendaPanel(5)}`);
  },

  parts: {
    list({ feed, scope }, { state, query }) {
      if (!feed.rows.length) return state.q || query.kategori ? empty('Tidak Ada Yang Cocok', 'Ubah kategori atau kata pencarian.', { name: 'search' }) : scope === 'published' ? starter() : empty(...EMPTY[scope], { name: 'news' });
      return html`<h2 class="sr-only">Daftar Informasi</h2><div class="feed">${feed.rows.map((p) => postRow(p))}</div>
        ${feed.total > feed.rows.length && html`<p style="margin-top:1.8rem;text-align:center"><button type="button" class="btn btn-quiet" data-do="lagi">Tampilkan Lebih Banyak</button></p>`}`;
    },
  },

  actions: {
    kategori: (el, ctx) => {
      ctx.state.limit = STEP;
      return ctx.setQuery({ kategori: el.dataset.value });
    },
    cari(el, ctx) {
      ctx.state.q = el.value.trim();
      find(el, ctx);
    },
    lagi(el, ctx) {
      ctx.state.limit = (ctx.state.limit ?? STEP) + STEP;
      return ctx.reload();
    },
  },
};

/** Selama belum ada tulisan, halaman ini mengajak menulis yang pertama */
const starter = () => html`<section class="section" style="margin-top:2.4rem"><div class="section-head"><div><h2>Belum Ada Informasi</h2><p>Semua karyawan bisa membaca dan berkomentar. Mulai dari salah satu ini.</p></div></div>
  <div class="types">${Object.entries(STARTER).map(([key, note]) => html`<a class="row" href="#/informasi/baru?kategori=${key}"><span class="row-icon">${icon(POST_ICON[key])}</span><span class="row-main"><b>${POST_CATEGORY[key]}</b><small>${note}</small></span>${icon('right')}</a>`)}</div></section>`;

/** Cari di server setelah ketikan berhenti sebentar */
const find = debounce(async (el, ctx) => {
  const asked = ctx.state.q;
  const feed = await listPosts({ scope: ctx.data.scope, category: ctx.query.kategori, search: asked }).catch(toastError);
  if (!feed || asked !== ctx.state.q || !el.isConnected) return; // jawaban lama, atau halamannya sudah ditinggalkan
  ctx.data.feed = feed;
  ctx.part('list');
}, 250);
