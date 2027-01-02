// Kritik dan saran: percakapan tertutup antara satu pengirim anonim dan HR

import { debounce, html } from '../core/dom.js';
import { app, isAdmin } from '../core/store.js';
import { FEEDBACK_CATEGORY } from '../domain/status.js';
import { listFeedback } from '../services/feedback.js';
import { feedbackRow, privacyPanel } from '../ui/feedback-row.js';
import { searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { board, empty, pageHead, panel } from '../ui/parts.js';
import { toastError } from '../ui/toast.js';

const STATE = { terbuka: false, selesai: true };
const filterOf = ({ query, state }) => ({ scope: isAdmin() && query.tab !== 'saya' ? 'inbox' : 'mine', category: query.kategori, closed: STATE[query.status] ?? null, search: state.q });

export default {
  tables: ['notifications'],

  load: async (ctx) => ({ rows: await listFeedback(filterOf(ctx)) }),

  view(data, { query, state }, parts) {
    const inbox = filterOf({ query, state }).scope === 'inbox';
    const chips = (name, options) => html`<div class="chips">${options.map(([key, label]) => html`<button type="button" class="chip" data-do="saring" data-name="${name}" data-value="${key}" aria-pressed="${(query[name] ?? '') === key}">${label}</button>`)}</div>`;
    return board(html`
      ${pageHead('Kritik Dan Saran', {
        note: inbox ? 'Masuk untuk HR. Nama pengirimnya tidak terlihat oleh siapa pun.' : 'Langsung ke HR, dan nama Anda tidak terlihat.',
        actions: html`<a class="btn" href="#/saran/baru">${icon('plus')}Tulis</a>`,
      })}
      ${isAdmin() && html`<div class="tabs"><a href="#/saran" ${inbox && html`aria-current="page"`}>Masuk${app.unreadFeedback > 0 && html`<span class="count">${app.unreadFeedback}</span>`}</a><a href="#/saran?tab=saya" ${!inbox && html`aria-current="page"`}>Kiriman Saya</a></div>`}
      <div class="filters">${chips('kategori', [['', 'Semua'], ...Object.entries(FEEDBACK_CATEGORY)])}${chips('status', [['', 'Semua Status'], ['terbuka', 'Terbuka'], ['selesai', 'Selesai']])}<span class="grow"></span>${searchBox({ value: state.q, placeholder: 'Cari Judul Atau Isi', input: 'cari' })}</div>
      ${parts.list}`, html`
      ${privacyPanel(inbox)}
      ${panel('Caranya', html`<ol class="tips is-steps"><li>Tulis kritik atau saran, pilih untuk semua HR atau satu orang HR.</li><li>HR membalas dengan nama terbuka, dan Anda bisa menjawab tetap tanpa nama.</li><li>Setelah beres, percakapannya ditandai selesai.</li></ol>`)}`);
  },

  parts: {
    list({ rows }, { query, state }) {
      if (rows.length) return html`<h2 class="sr-only">Daftar Kritik Dan Saran</h2><div class="feed">${rows.map(feedbackRow)}</div>`;
      if (state.q || query.kategori || query.status) return empty('Tidak Ada Yang Cocok', 'Ubah penyaring atau kata pencarian.', { name: 'search' });
      return isAdmin() && query.tab !== 'saya' ? empty('Belum Ada Yang Masuk', 'Kritik dan saran dari karyawan akan muncul di sini, dan Anda mendapat notifikasi.', { name: 'feedback' })
        : empty('Belum Ada Kiriman', 'Ada yang mengganjal, atau ada ide supaya kerja lebih enak? HR membacanya tanpa tahu siapa pengirimnya.', { name: 'feedback', action: html`<a class="btn" href="#/saran/baru">Tulis Kritik Atau Saran</a>` });
    },
  },

  actions: {
    saring: (el, ctx) => ctx.setQuery({ [el.dataset.name]: el.dataset.value }),
    cari(el, ctx) {
      ctx.state.q = el.value.trim();
      find(ctx);
    },
  },
};

const find = debounce(async (ctx) => {
  const asked = ctx.state.q;
  const rows = await listFeedback(filterOf(ctx)).catch(toastError);
  if (!rows || asked !== ctx.state.q || !ctx.root.isConnected) return;
  ctx.data.rows = rows;
  ctx.part('list');
}, 250);
