// Panduan di dalam aplikasi, menurut hak akses pemakainya. Setiap hak akses punya berkas sendiri,
// dan yang diunduh hanya yang boleh dibacanya. Perbarui berkasnya setiap kali fitur berubah.

import { $, html } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { app, isAdmin, isLead, isSuper } from '../../core/store.js';
import { roleOf } from '../../domain/status.js';
import { rulesFor } from '../../services/rules.js';
import { pageHead } from '../../ui/parts.js';

const CHAPTERS = [
  [isAdmin, () => import('./admin.js')],
  [isSuper, () => import('./super.js')],
  [() => isLead() || app.approver, () => import('./team.js')],
  [() => true, () => import('./employee.js')],
];

export default {
  async load() {
    const mine = CHAPTERS.filter(([allowed]) => allowed()).map(([, file]) => file());
    const [rules, ...files] = await Promise.all([isAdmin() ? rulesFor(today()) : null, ...mine]);
    // Topik bisa dibatasi lagi: [id, judul, isi, boleh]
    return { rules, chapters: files.map(({ default: c }) => ({ title: c.title, topics: c.topics.filter(([, , , allowed]) => !allowed || allowed()) })) };
  },

  view({ rules, chapters }) {
    const several = chapters.length > 1;
    return html`<div class="split">
      <div class="split-nav">${pageHead('Panduan', { note: several && `Sesuai hak akses Anda, ${roleOf(app.me)}.` })}<nav class="subnav" aria-label="Isi Panduan">${chapters.map(({ title, topics }) => html`
        ${several && html`<b class="subnav-title">${title}</b>`}${topics.map(([id, name]) => html`<a href="#topik-${id}" data-do="ke" data-id="${id}">${name}</a>`)}`)}</nav></div>
      <div class="split-main"><div class="manual">${chapters.map(({ topics }) => topics.map(([id, name, body]) => html`<section id="topik-${id}"><h2>${name}</h2>${body({ rules })}</section>`))}</div></div>
    </div>`;
  },

  actions: {
    ke(el, ctx, event) {
      event.preventDefault();
      $(`#topik-${el.dataset.id}`, ctx.root).scrollIntoView({ behavior: 'smooth' });
    },
  },
};
