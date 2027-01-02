// Satu percakapan. Pengirimnya selalu tertulis "Pengirim", dan HR selalu tertulis namanya.

import { html, withLinks } from '../core/dom.js';
import { dateShort, dateTime } from '../core/format.js';
import { app, isAdmin, loadApp } from '../core/store.js';
import { signed } from '../domain/identity.js';
import { FEEDBACK_CATEGORY } from '../domain/status.js';
import { deleteFeedback, openFeedback, replyFeedback, setFeedback } from '../services/feedback.js';
import { confirmDialog } from '../ui/dialog.js';
import { privacyPanel } from '../ui/feedback-row.js';
import { icon } from '../ui/icon.js';
import { avatar, board, empty, pageHead, panel, pill } from '../ui/parts.js';
import { askPin, pinText } from '../ui/pin.js';
import { openPop } from '../ui/popover.js';
import { toast, toastError } from '../ui/toast.js';

const mask = html`<span class="avatar is-secret" aria-hidden="true">${icon('secret')}</span>`;
const closer = (by) => (by.title ? signed(by) : `oleh pengirim, ${dateShort(by.at)}`);

export default {
  tables: ['notifications'],

  async load({ params }) {
    const row = await openFeedback(params.id);
    if (app.unreadFeedback) loadApp().catch(console.error);
    return { row };
  },

  view({ row: f }, { state }) {
    if (!f) return empty('Percakapan Tidak Ditemukan', 'Mungkin sudah dihapus pengirimnya, atau ditujukan ke HR lain.', { page: true, name: 'feedback', action: html`<a class="btn btn-quiet" href="#/saran">Ke Kritik Dan Saran</a>` });
    return board(html`
      ${pageHead(f.title, { back: [f.mine && isAdmin() ? '#/saran?tab=saya' : '#/saran', 'Kritik Dan Saran'], actions: html`<button class="btn btn-quiet" data-do="lain" aria-expanded="false">${icon('more')}Lainnya</button>` })}
      <article class="article"><div class="person">${mask}<span><b>${f.mine ? 'Anda, tanpa nama' : 'Pengirim'}</b><small>${FEEDBACK_CATEGORY[f.category]} untuk ${f.recipient ? f.recipient.name : 'semua HR'}, ${dateShort(f.sent_on)}</small></span>${f.closed_by && pill('Selesai', 'hadir')}</div>
        <div class="prose">${withLinks(f.body)}</div>
        ${(f.pinned || f.closed_by) && html`<p class="stamps" style="margin-top:2.2rem">${f.pinned && html`<span>${pinText(f)}${f.pinned_by && ` oleh ${signed(f.pinned_by)}`}</span>`}${f.closed_by && html`<span>Ditandai selesai ${closer(f.closed_by)}</span>`}</p>`}</article>
      <section class="section"><div class="section-head"><h2>Percakapan${f.thread.length > 0 && ` (${f.thread.length})`}</h2></div>
        ${f.thread.length > 0 ? html`<ul class="thread">${f.thread.map((r) => html`<li>${r.author ? avatar(r.author.name) : mask}<div><b>${r.author ? r.author.name : f.mine ? 'Anda' : 'Pengirim'}</b> <small>${r.author ? `${r.author.title}, ${dateTime(r.author.at)}` : `${f.mine ? 'tanpa nama, ' : ''}${dateShort(r.on)}`}</small><p>${withLinks(r.body)}</p></div></li>`)}</ul>`
          : html`<p class="muted">${f.mine ? 'Belum ada balasan dari HR. Anda akan mendapat notifikasi begitu dibalas.' : 'Belum dibalas. Nama dan jabatan Anda tertulis di balasan.'}</p>`}
        ${f.closed_by ? html`<p class="muted" style="margin-top:1.6rem">Percakapan ini sudah selesai. <button type="button" class="link" data-do="buka">Buka Lagi</button></p>`
          : html`<form class="reply" data-do="balas" novalidate><textarea class="input" name="body" maxlength="2000" aria-label="Tulis Balasan" placeholder="${f.mine ? 'Balas tanpa nama' : `Balas sebagai ${app.me.full_name}`}" data-input="draf">${state.draft ?? ''}</textarea>
            <div class="reply-foot"><button type="button" class="btn btn-quiet" data-do="selesai">${icon('check')}Tandai Selesai</button><button class="btn">Kirim Balasan</button></div></form>`}</section>`, html`
      ${privacyPanel(!f.mine)}
      ${!f.mine && panel('Membalas Dengan Baik', html`<ul class="tips"><li>Ucapkan terima kasih dulu, lalu sebutkan tindak lanjutnya dan kapan.</li><li>Jangan menanyakan siapa pengirimnya.</li></ul>`)}`, 'form');
  },

  actions: {
    draf(el, ctx) {
      ctx.state.draft = el.value;
    },
    async balas(form, ctx) {
      const text = form.elements.body.value.trim();
      if (!text) {
        form.elements.body.focus();
        return;
      }
      await replyFeedback(ctx.data.row.id, text);
      ctx.state.draft = '';
      await ctx.reload();
    },
    selesai: (el, ctx) => MORE.selesai(ctx),
    buka: (el, ctx) => MORE.buka(ctx),
    lain(el, ctx) {
      const { row: f } = ctx.data;
      const box = openPop(el, html`
        ${f.can_manage && html`<button type="button" data-x="sematkan">${icon('stick')}${f.pinned ? 'Ganti Lama Sematan' : 'Sematkan Di Atas'}</button>${f.pinned && html`<button type="button" data-x="lepas">${icon('stick')}Lepas Sematan</button>`}`}
        <button type="button" data-x="${f.closed_by ? 'buka' : 'selesai'}">${icon(f.closed_by ? 'unlock' : 'check')}${f.closed_by ? 'Buka Lagi' : 'Tandai Selesai'}</button>
        ${f.mine && html`<hr><button type="button" class="danger" data-x="hapus">${icon('trash')}Hapus Percakapan</button>`}`);
      box?.addEventListener('click', (event) => {
        const kind = event.target.closest('[data-x]')?.dataset.x;
        if (kind) MORE[kind](ctx).catch(toastError);
      });
    },
  },
};

const change = async (ctx, changes, message) => {
  await setFeedback(ctx.data.row.id, changes);
  toast(message);
  await ctx.reload();
};
const MORE = {
  selesai: (ctx) => change(ctx, { closed: true }, 'Ditandai selesai.'),
  buka: (ctx) => change(ctx, { closed: false }, 'Percakapan dibuka lagi.'),
  lepas: (ctx) => change(ctx, { pinned: false }, 'Sematan dilepas.'),
  async sematkan(ctx) {
    const choice = await askPin();
    if (choice) await change(ctx, { pinned: true, until: choice.until }, 'Disematkan di paling atas.');
  },
  async hapus(ctx) {
    if (!await confirmDialog({ title: 'Hapus Percakapan Ini?', body: 'Tulisan Anda dan semua balasannya hilang, juga dari sisi HR.', yes: 'Hapus', danger: true })) return;
    await deleteFeedback(ctx.data.row.id);
    toast('Percakapan dihapus.');
    ctx.go('/saran');
  },
};
