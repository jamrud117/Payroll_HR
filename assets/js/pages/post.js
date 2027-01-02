// Satu informasi beserta komentarnya

import { html, withLinks } from '../core/dom.js';
import { ago, dateTime } from '../core/format.js';
import { app, isAdmin, loadApp } from '../core/store.js';
import { awaited, lastDecision, signed } from '../domain/identity.js';
import { POST_CATEGORY, POST_STATUS, unitOf } from '../domain/status.js';
import { openFile, removeFiles } from '../services/files.js';
import { addComment, decidePost, deleteComment, deletePost, listPosts, openPost, setPost } from '../services/posts.js';
import { addFiles, dropFile, fileInput, fileView, loadPhotos, openPhoto, pickedFiles, saveWithFiles } from '../ui/attachments.js';
import { askDialog, confirmDialog } from '../ui/dialog.js';
import { printPost } from '../ui/documents.js';
import { icon } from '../ui/icon.js';
import { avatar, board, empty, gauge, notice, pageHead, panel, pill } from '../ui/parts.js';
import { askPin, pinText } from '../ui/pin.js';
import { openPop } from '../ui/popover.js';
import { postRow } from '../ui/post-row.js';
import { toast, toastError } from '../ui/toast.js';
import { trailView } from '../ui/trail.js';

/** Kelompok file di halaman ini: milik tulisannya, lalu milik tiap komentar */
const groups = (post) => [post.files, ...post.thread.map((c) => c.files)];
const pathsOf = (files) => files.map((f) => f.path);
/** Hapus file yang tulisannya sudah hilang. Gagal di sini tidak perlu mengganggu pengguna. */
const tidyFiles = (files) => files.length && removeFiles(pathsOf(files)).catch(console.error);

export default {
  tables: ['posts', 'post_comments', 'notifications'],

  async load({ params }) {
    const [post, others] = await Promise.all([openPost(params.id), listPosts({ limit: 6 })]);
    // Angka belum dibaca di menu ikut berkurang begitu tulisannya dibuka
    if (app.unreadPosts) loadApp().catch(console.error);
    return { post, others: others.rows.filter((p) => p.id !== params.id).slice(0, 5) };
  },

  view({ post: p, others }, { state }, parts) {
    if (!p) return empty('Informasi Tidak Ditemukan', 'Mungkin sudah dihapus, atau belum disetujui.', { page: true, name: 'news', action: html`<a class="btn btn-quiet" href="#/informasi">Ke Informasi</a>` });
    const mine = p.author.id === app.me.id;
    const live = p.status === 'published';
    const deciding = p.can_decide || p.can_override;
    return board(html`
      ${pageHead(p.title, {
        back: ['#/informasi', 'Informasi'],
        actions: isAdmin() ? html`<button class="btn btn-quiet" data-do="lain" aria-expanded="false">${icon('more')}Lainnya</button>`
          : mine && !live ? html`<button class="btn btn-danger" data-do="hapus">${icon('trash')}Hapus</button><a class="btn btn-quiet" href="#/informasi/${p.id}/ubah">${icon('edit')}Ubah</a>`
            : live && html`<button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak</button>`,
      })}
      <article class="article">
        <div class="person">${avatar(p.author.full_name)}<span><b>${p.author.full_name}</b><small>${unitOf(p.author)}</small></span></div>
        ${!live && html`<div style="margin-bottom:2rem">${verdict(p, mine)}</div>`}
        <div class="prose">${withLinks(p.body)}</div>
        ${fileView(p.files)}
        ${history(p, live)}
      </article>
      ${!live && html`<section class="section"><div class="section-head"><div><h2>Persetujuan</h2><p>Mengikuti template ${p.flow.template}.</p></div></div>${trailView(p, { by: { name: p.author.full_name, title: unitOf(p.author) }, at: p.created_at, verb: 'Ditulis' })}</section>`}
      ${deciding && html`<div class="form-foot"><button class="btn btn-quiet" data-do="tolak">Tolak</button><button class="btn" data-do="setujui">${p.can_override ? 'Setujui Mewakili' : 'Setujui'}</button></div>`}
      ${live && comments(p, state, parts)}`, html`
      ${p.readers && panel('Sudah Dibaca', readers(p.readers))}
      ${others.length > 0 && panel('Informasi Lain', html`<div class="feed is-single">${others.map((x) => postRow(x, { brief: true }))}</div>`, ['#/informasi', 'Lihat Semua'])}`, 'form');
  },

  parts: {
    replyFiles: (data, { state }) => pickedFiles(state.files ?? []),
  },

  ready(root, { post }) {
    if (post) loadPhotos(root, groups(post).flat()).catch(toastError);
  },

  actions: {
    foto: (el, ctx) => openPhoto(groups(ctx.data.post).find((files) => files.some((f) => f.path === el.dataset.key)), el.dataset.key),
    dokumen: (el) => openFile(el.dataset.path),
    tambahFile(input, ctx) {
      ctx.state.files = addFiles(ctx.state.files ?? [], input.files);
      input.value = '';
      ctx.part('replyFiles');
    },
    lepasFile(el, ctx) {
      ctx.state.files = dropFile(ctx.state.files, +el.dataset.index);
      ctx.part('replyFiles');
    },
    draf(el, ctx) {
      ctx.state.draft = el.value;
    },
    async komentar(form, ctx) {
      const { state, data } = ctx;
      const text = form.elements.body.value.trim();
      const files = state.files ?? [];
      if (!text && !files.length) {
        form.elements.body.focus();
        return;
      }
      await saveWithFiles(`informasi/${app.me.id}`, files, (saved) => addComment(data.post.id, text, saved));
      Object.assign(state, { draft: '', files: [] });
      await ctx.reload();
    },
    async hapusKomentar(el, ctx) {
      if (!await confirmDialog({ title: 'Hapus Komentar Ini?', yes: 'Hapus', danger: true })) return;
      await deleteComment(el.dataset.id);
      await tidyFiles(ctx.data.post.thread.find((c) => c.id === el.dataset.id)?.files ?? []);
      toast('Komentar dihapus.');
      await ctx.reload();
    },
    async setujui(el, ctx) {
      await decidePost(ctx.data.post.id, true);
      await ctx.reload();
      toast(ctx.data.post.status === 'published' ? 'Sudah tampil untuk semua karyawan.' : 'Disetujui, dan diteruskan ke tahap berikutnya.');
    },
    async tolak(el, ctx) {
      const note = await askDialog({ title: 'Tolak Tulisan Ini?', body: 'Penulisnya bisa memperbaiki lalu mengirim lagi.', label: 'Alasan Penolakan', yes: 'Tolak', danger: true });
      if (note == null) return;
      await decidePost(ctx.data.post.id, false, note);
      toast('Tulisan ditolak.');
      ctx.go('/informasi?tab=antrean');
    },
    hapus: (el, ctx) => remove(ctx),
    cetak: (el, ctx) => printPost(ctx.data.post),
    lain(el, ctx) {
      const { post: p } = ctx.data;
      const live = p.status === 'published';
      const box = openPop(el, html`
        <a href="#/informasi/${p.id}/ubah">${icon('edit')}Ubah Tulisan</a>
        <button type="button" data-x="cetak">${icon('print')}Cetak</button>
        ${live && html`${p.pinned && html`<button type="button" data-x="lepas">${icon('stick')}Lepas Sematan</button>`}<button type="button" data-x="sematkan">${icon('stick')}${p.pinned ? 'Ganti Lama Sematan' : 'Sematkan Di Atas'}</button>
        <button type="button" data-x="komentar">${icon(p.comments_open ? 'lock' : 'unlock')}${p.comments_open ? 'Tutup Komentar' : 'Buka Komentar'}</button>`}
        <hr><button type="button" class="danger" data-x="hapus">${icon('trash')}Hapus</button>`);
      box?.addEventListener('click', (event) => {
        const kind = event.target.closest('[data-x]')?.dataset.x;
        if (kind) MORE[kind](ctx).catch(toastError);
      });
    },
  },
};

const MORE = {
  async sematkan(ctx) {
    const choice = await askPin();
    if (!choice) return;
    await setPost(ctx.data.post.id, { pinned: true, until: choice.until });
    toast('Disematkan di paling atas.');
    await ctx.reload();
  },
  async lepas(ctx) {
    await setPost(ctx.data.post.id, { pinned: false });
    toast('Sematan dilepas.');
    await ctx.reload();
  },
  async komentar(ctx) {
    const { post } = ctx.data;
    await setPost(post.id, { comments: !post.comments_open });
    toast(post.comments_open ? 'Komentar ditutup.' : 'Komentar dibuka.');
    await ctx.reload();
  },
  cetak: (ctx) => printPost(ctx.data.post),
  hapus: remove,
};

async function remove(ctx) {
  const { post } = ctx.data;
  if (!await confirmDialog({ title: `Hapus ${post.title}?`, body: post.comments ? `${post.comments} komentar di dalamnya ikut terhapus.` : 'Tulisan ini hilang untuk semua orang.', yes: 'Hapus', danger: true })) return;
  await deletePost(post.id);
  await tidyFiles(groups(post).flat());
  toast('Tulisan dihapus.');
  ctx.go('/informasi');
}

/** Semua yang pernah terjadi pada tulisan ini, dengan nama orangnya */
function history(p, live) {
  const decision = live && lastDecision(p.flow);
  return html`<p class="stamps" style="margin-top:2.2rem"><span>${POST_CATEGORY[p.category]}, ${live ? `tampil ${dateTime(p.published_at)}` : `ditulis ${dateTime(p.created_at)}`}</span>
    ${decision && decision.id !== p.author.id && html`<span>Disetujui ${signed(decision)}</span>`}${p.edited_by ? html`<span>Diubah ${signed(p.edited_by)}</span>` : p.edited_at && html`<span>Diubah ${dateTime(p.edited_at)}</span>`}
    ${p.pinned && html`<span>${pinText(p)}${p.pinned_by && ` oleh ${signed(p.pinned_by)}`}</span>`}${!p.comments_open && p.closed_by && html`<span>Komentar ditutup ${signed(p.closed_by)}</span>`}</p>`;
}

function verdict(p, mine) {
  if (p.status === 'rejected') return notice(html`<b>Ditolak ${signed(lastDecision(p.flow))}.</b> ${p.decision_note}${mine && ' Perbaiki lewat tombol Ubah, lalu kirim lagi.'}`, { tone: 'bad', name: 'x-circle' });
  return notice(html`${pill(POST_STATUS.pending.label, 'tunggu')} ${mine ? 'Tulisan ini baru terlihat oleh Anda, HR, dan yang menyetujui.' : p.can_decide ? 'Belum terlihat karyawan lain. Periksa isinya, lalu setujui atau tolak.' : `Menunggu ${p.waiting.length ? awaited(p) : 'tahap yang belum ada orangnya'}.`}`, { name: 'clock' });
}

const comments = (p, state, parts) => html`<section class="section"><div class="section-head"><h2>Komentar${p.thread.length > 0 && ` (${p.thread.length})`}</h2></div>
  ${p.thread.length > 0 && html`<ul class="thread">${p.thread.map((c) => html`<li>${avatar(c.author.full_name)}<div><b>${c.author.full_name}</b> <small title="${dateTime(c.created_at)}">${unitOf(c.author)}, ${ago(c.created_at)}</small>${c.body && html`<p>${withLinks(c.body)}</p>`}${fileView(c.files)}</div>
    ${(isAdmin() || c.author.id === app.me.id) && html`<button type="button" class="icon-btn" data-do="hapusKomentar" data-id="${c.id}" aria-label="Hapus Komentar ${c.author.full_name}">${icon('trash')}</button>`}</li>`)}</ul>`}
  ${p.comments_open ? html`<form class="reply" data-do="komentar" novalidate><textarea class="input" name="body" maxlength="1000" aria-label="Tulis Komentar" placeholder="${p.thread.length ? 'Tulis komentar' : 'Jadilah yang pertama berkomentar'}" data-input="draf">${state.draft ?? ''}</textarea>${parts.replyFiles}
    <div class="reply-foot"><label class="btn btn-quiet">${icon('paperclip')}Foto Atau PDF${fileInput}</label><button class="btn">Kirim Komentar</button></div></form>`
    : html`<p class="muted" style="margin-top:1.6rem">Komentar untuk informasi ini ditutup.</p>`}</section>`;

/** Hanya HR: berapa orang yang sudah membaca dan siapa yang belum */
function readers({ total, read, missing }) {
  if (!total) return html`<p>Belum ada karyawan lain yang akunnya aktif.</p>`;
  return html`<p class="figure">${read} <small>dari ${total} karyawan</small></p>${gauge([['seen', read]], total, `${read} dari ${total} karyawan sudah membaca`)}
    ${missing.length > 0 ? html`<p>Belum membaca: ${missing.slice(0, 12).join(', ')}${missing.length > 12 && ` dan ${missing.length - 12} orang lagi`}.</p>` : html`<p>Semua karyawan sudah membaca.</p>`}`;
}
