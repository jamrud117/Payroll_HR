// Dialog kecil untuk konfirmasi dan isian pendek. Isian panjang memakai halaman penuh, bukan dialog.

import { $, element, html } from '../core/dom.js';
import { textarea, validate } from './form.js';

/** Buka dialog dan tunggu isiannya: { data, form }, atau null bila ditutup. Yang wajib diperiksa dulu. kind: 'wide' atau 'photo'. */
export function openDialog(content, { kind, rules, onOpen } = {}) {
  return new Promise((resolve) => {
    const box = element(html`<dialog class="${kind && `dialog-${kind}`}"><form method="dialog" novalidate>${content}</form></dialog>`);
    document.body.append(box);
    const form = $('form', box);
    let result = null;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = validate(form, rules);
      if (!data) return;
      result = { data, form };
      box.close();
    });
    box.addEventListener('click', (event) => {
      if (event.target === box || event.target.closest('[data-close]')) box.close();
    });
    box.addEventListener('close', () => {
      box.remove();
      resolve(result);
    });
    onOpen?.(box);
    box.showModal();
  });
}

/** Dialog dengan judul, isian, dan dua tombol. Pilihan lain sama dengan openDialog. */
export const formDialog = ({ title, body, fields, yes = 'Simpan', no = 'Batal', danger = false, ...options }) => openDialog(html`
  <div class="dialog-body"><h2>${title}</h2>${body && html`<p>${body}</p>`}${fields}</div>
  <div class="dialog-foot">
    <button type="button" class="btn btn-quiet" data-close>${no}</button>
    <button class="btn ${danger && 'btn-solid-danger'}" value="ya" ${!fields && 'autofocus'}>${yes}</button>
  </div>`, options);

export const confirmDialog = async (question) => !!await formDialog({ yes: 'Ya', ...question });

/** Minta satu isian teks. Mengembalikan teksnya, atau null bila dibatalkan. */
export async function askDialog({ label, ...question }) {
  const result = await formDialog({ ...question, fields: textarea({ name: 'text', label }), rules: { text: ({ text }) => (text.length < 3 ? 'Wajib diisi.' : '') } });
  return result && result.data.text;
}
