// Tulis atau ubah informasi, dengan pratinjau yang mengikuti ketikan

import { $, html, paint, withLinks } from '../core/dom.js';
import { dateLong } from '../core/format.js';
import { app, isAdmin } from '../core/store.js';
import { holidayRule, POST_CATEGORY, unitOf } from '../domain/status.js';
import { openFile, prepareUrls, removeFiles } from '../services/files.js';
import { openPost, savePost } from '../services/posts.js';
import { addFiles, dropFile, fileInput, fileView, openPhoto, pickedFiles, saveWithFiles } from '../ui/attachments.js';
import { field, readForm, section, textarea, toggle, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { avatar, board, empty, pageHead, panel } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const BLANK = { category: 'umum', title: '', body: '', files: [], comments_open: true };

const RULE_TEXT = {
  libur: 'Kantor libur dan saldo cuti tidak dipotong.',
  potong: 'Kantor libur. Saldo cuti tahunan dipotong 1 hari.',
  masuk: 'Kantor tetap masuk dengan jam kerja seperti biasa.',
};

/** Tulisan awal: dari tombol Umumkan di Pengaturan, Hari Libur, atau dari kategori yang dipilih */
function draftFor({ libur, kategori }) {
  const h = app.holidays.get(libur);
  if (!h) return kategori in POST_CATEGORY ? { ...BLANK, category: kategori } : BLANK;
  const rule = holidayRule(h);
  return { ...BLANK, category: 'libur', title: `${h.name}${rule === 'masuk' ? ', Tetap Masuk' : ''}`.slice(0, 120), body: `${dateLong(h.holiday_date)}. ${RULE_TEXT[rule]}` };
}

export default {
  async load({ params, query, state }) {
    const post = params.id ? await openPost(params.id) : draftFor(query);
    if (!post || (post.id && !isAdmin() && (post.author.id !== app.me.id || post.status === 'published'))) return { post: null };
    state.files = post.files;
    await prepareUrls(post.files.map((f) => f.path));
    return { post };
  },

  view({ post: p }, ctx, parts) {
    if (!p) return empty('Tulisan Ini Tidak Bisa Diubah', 'Tulisan yang sudah tampil hanya bisa diubah HR.', { name: 'news', action: html`<a class="btn btn-quiet" href="#/informasi">Ke Informasi</a>` });
    const back = p.id ? `#/informasi/${p.id}` : '#/informasi';
    const live = isAdmin() && (!p.id || p.status === 'published');
    return board(html`
      ${pageHead(p.id ? 'Ubah Informasi' : 'Tulis Informasi', { back: [back, p.id ? 'Kembali' : 'Informasi'], note: isAdmin() ? '' : 'Tampil untuk semua karyawan setelah disetujui HR.' })}
      <form data-do="simpan" data-input="pratinjau" novalidate>
        ${section('Tulisan', '', html`<div class="stack">
          <div class="field"><span class="label">Kategori</span><div class="chips">${Object.entries(POST_CATEGORY).map(([key, label]) => html`<label class="chip"><input type="radio" name="category" value="${key}" ${key === p.category && 'checked'}>${label}</label>`)}</div></div>
          ${field({ name: 'title', label: 'Judul', value: p.title, required: true, maxlength: 120, placeholder: 'Contoh: Jadwal Libur Akhir Tahun' })}
          ${textarea({ name: 'body', label: 'Isi', value: p.body, required: true, maxlength: 5000, rows: 11, placeholder: 'Tulis tanggal, tempat, dan siapa yang perlu tahu. Alamat web otomatis bisa diklik.' })}</div>`)}
        ${section('Pelengkap', '', html`<div class="stack">
          <div class="field"><span class="label">Foto Dan PDF <span class="opt">(opsional)</span></span>
            <label class="upload">${icon('paperclip')}<span><b>Pilih File, Atau Seret Ke Sini</b><small class="muted">Misalnya surat edaran atau poster acara. Paling banyak 5 file, PDF maksimal 5 MB.</small></span>${fileInput}</label>
            ${parts.files}</div>
          ${toggle({ name: 'comments_open', label: 'Boleh Dikomentari', checked: p.comments_open })}</div>`)}
        <div class="form-foot"><a class="btn btn-quiet" href="${back}">Batal</a><button class="btn">${live ? (p.id ? 'Simpan Perubahan' : 'Tampilkan Sekarang') : isAdmin() ? 'Simpan Perubahan' : 'Kirim Ke HR'}</button></div>
      </form>`, html`
      ${panel('Pratinjau', html`<div data-preview></div>${parts.shown}`)}
      ${panel('Supaya Cepat Dimengerti', html`<ul class="tips"><li>Judul langsung menyebut pokoknya, misalnya "Kantor Libur 24 Desember".</li><li>Satu tulisan untuk satu kabar.</li><li>Untuk peraturan baru, tulis mulai berlakunya dan lampirkan suratnya.</li></ul>`)}`, 'form');
  },

  parts: {
    files: (data, { state }) => pickedFiles(state.files ?? []),
    shown: (data, { state }) => fileView(state.files ?? []),
  },

  ready: (root, { post }) => post && preview(root),

  actions: {
    pratinjau: (form, ctx) => preview(ctx.root),
    tambahFile(input, ctx) {
      changeFiles(ctx, addFiles(ctx.state.files, input.files));
      input.value = '';
    },
    lepasFile: (el, ctx) => changeFiles(ctx, dropFile(ctx.state.files, +el.dataset.index)),
    foto: (el, ctx) => openPhoto(ctx.state.files, el.dataset.key),
    dokumen: (el) => openFile(el.dataset.path),
    async simpan(form, ctx) {
      const { post } = ctx.data;
      const data = validate(form, {
        title: (d) => (d.title.length < 3 ? 'Paling sedikit 3 huruf.' : ''),
        body: (d) => (d.body.length < 3 ? 'Paling sedikit 3 huruf.' : ''),
      });
      if (!data) return;
      const { category, title, body, comments_open } = data;
      const row = await saveWithFiles(`informasi/${app.me.id}`, ctx.state.files, (files) => savePost({ id: post.id ?? null, category, title, body, comments_open, files }));
      const dropped = post.files.filter((f) => !row.files.some((x) => x.path === f.path)).map((f) => f.path);
      if (dropped.length) await removeFiles(dropped).catch(console.error);
      toast(row.status === 'published' ? (post.id ? 'Perubahan disimpan.' : 'Informasi sudah tampil untuk semua karyawan.') : isAdmin() ? 'Perubahan disimpan.' : 'Terkirim ke HR. Anda diberi tahu setelah diputuskan.');
      ctx.go(`/informasi/${row.id}`);
    },
  },
};

function changeFiles(ctx, files) {
  ctx.state.files = files;
  ctx.part('files');
  ctx.part('shown');
}

function preview(root) {
  const { category, title, body } = readForm($('form', root));
  paint($('[data-preview]', root), html`<div class="person" style="margin-bottom:1.4rem">${avatar(app.me.full_name)}<span><b>${app.me.full_name}</b><small>${unitOf(app.me)}, ${POST_CATEGORY[category]}</small></span></div>
    <h3>${title || 'Judul Informasi'}</h3><div class="prose" style="margin-top:.6rem;font-size:1.4rem">${body ? withLinks(body) : 'Isi tulisan muncul di sini.'}</div>`);
}
