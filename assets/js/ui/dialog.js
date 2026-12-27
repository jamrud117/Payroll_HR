// Dialog kecil untuk konfirmasi. Isian panjang memakai halaman penuh, bukan dialog.

import { $, element, html } from '../core/dom.js';

/** Buka dialog dan tunggu hasilnya. `content` berisi form dengan tombol submit bernilai (value). kind: 'wide' atau 'photo'. */
export function openDialog(content, { kind, onOpen } = {}) {
  return new Promise((resolve) => {
    const box = element(html`<dialog class="${kind && `dialog-${kind}`}"><form method="dialog" novalidate>${content}</form></dialog>`);
    document.body.append(box);
    const form = $('form', box);
    let result = null;
    box.close = ((close) => (value) => {
      result = value ?? null;
      close.call(box);
    })(box.close);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      box.close({ value: event.submitter?.value ?? '', data: Object.fromEntries(new FormData(form)), form });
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

export async function confirmDialog({ title, body, yes = 'Ya', no = 'Batal', danger = false }) {
  const result = await openDialog(html`
    <div class="dialog-body"><h2>${title}</h2>${body && html`<p>${body}</p>`}</div>
    <div class="dialog-foot">
      <button type="button" class="btn btn-quiet" data-close>${no}</button>
      <button class="btn ${danger && 'btn-solid-danger'}" value="ya" autofocus>${yes}</button>
    </div>`);
  return result?.value === 'ya';
}

/** Minta satu isian teks. Mengembalikan teksnya, atau null bila dibatalkan. */
export async function askDialog({ title, body, label, value = '', yes = 'Simpan', danger = false, required = true }) {
  const result = await openDialog(html`
    <div class="dialog-body">
      <h2>${title}</h2>${body && html`<p>${body}</p>`}
      <div class="field"><label class="label" for="dialog-text">${label}</label><textarea class="input" id="dialog-text" name="text" autofocus>${value}</textarea><p class="error"></p></div>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn btn-quiet" data-close>Batal</button>
      <button class="btn ${danger && 'btn-solid-danger'}" value="ya">${yes}</button>
    </div>`, {
    onOpen(box) {
      if (!required) return;
      $('form', box).addEventListener('submit', (event) => {
        if ($('textarea', box).value.trim().length >= 3) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        $('.error', box).textContent = 'Wajib diisi.';
        $('textarea', box).focus();
      }, { capture: true });
    },
  });
  return result?.value === 'ya' ? result.data.text.trim() : null;
}
