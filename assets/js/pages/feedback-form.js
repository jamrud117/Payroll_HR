import { html } from '../core/dom.js';
import { FEEDBACK_CATEGORY } from '../domain/status.js';
import { hrNames, sendFeedback } from '../services/feedback.js';
import { privacyPanel } from '../ui/feedback-row.js';
import { field, section, select, textarea, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { board, notice, pageHead, panel } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

export default {
  load: async () => ({ names: await hrNames() }),

  view: ({ names }) => board(html`
    ${pageHead('Tulis Kritik Atau Saran', { back: ['#/saran', 'Kritik Dan Saran'] })}
    <form data-do="kirim" novalidate>${section('Tulisan', '', html`<div class="stack">
      ${notice(html`<b>Nama Anda tidak ikut terkirim.</b> HR hanya melihat isi tulisan dan tanggalnya.`, { name: 'secret' })}
      <div class="field"><span class="label">Jenis</span><div class="chips">${Object.entries(FEEDBACK_CATEGORY).map(([key, label], i) => html`<label class="chip"><input type="radio" name="category" value="${key}" ${i === 1 && 'checked'}>${label}</label>`)}</div></div>
      ${select({ name: 'recipient', label: 'Ditujukan Kepada', options: [['', 'Semua HR'], ...names.map((n) => [n.id, n.name])], help: 'Yang ditujukan ke satu orang hanya bisa dibuka orang itu.' })}
      ${field({ name: 'title', label: 'Judul', required: true, maxlength: 120, placeholder: 'Contoh: Kipas Di Area Packing Kurang' })}
      ${textarea({ name: 'body', label: 'Isi', required: true, maxlength: 5000, rows: 10, placeholder: 'Ceritakan keadaannya, akibatnya, dan perbaikan yang Anda harapkan.' })}</div>`)}
      <div class="form-foot"><a class="btn btn-quiet" href="#/saran">Batal</a><button class="btn">${icon('send')}Kirim Tanpa Nama</button></div></form>`, html`
    ${privacyPanel(false)}
    ${panel('Supaya Cepat Ditindaklanjuti', html`<ul class="tips"><li>Satu tulisan untuk satu hal.</li><li>Sebut tempat dan waktunya secara umum, misalnya "shift pagi" atau "area gudang".</li><li>Tulis usul perbaikannya bila ada.</li></ul>`)}`, 'form'),

  actions: {
    async kirim(form, ctx) {
      const data = validate(form, { title: (d) => (d.title.length < 3 ? 'Paling sedikit 3 huruf.' : ''), body: (d) => (d.body.length < 3 ? 'Paling sedikit 3 huruf.' : '') });
      if (!data) return;
      const id = await sendFeedback(data);
      toast('Terkirim tanpa nama. Balasan HR akan muncul di sini.');
      ctx.go(`/saran/${id}`);
    },
  },
};
