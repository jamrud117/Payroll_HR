// Logo dan nama aplikasi: unggah, periksa syaratnya, dan lihat hasilnya di setiap tempat sebelum disimpan

import { $, html, paint } from '../../core/dom.js';
import { app } from '../../core/store.js';
import { LOGO_ACCEPT, readLogo, saveBrand } from '../../services/brand.js';
import { brandMark, brandUrl } from '../../ui/brand.js';
import { confirmDialog } from '../../ui/dialog.js';
import { field, readForm, section, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { letterhead } from '../../ui/print.js';
import { toast } from '../../ui/toast.js';
import { stamps } from '../../ui/trail.js';
import { settingsPage } from './layout.js';

const RULES = [
  ['Format', 'PNG, SVG, WebP, atau JPG. Paling besar 5 MB.'],
  ['Ukuran', 'Persegi 512 x 512 piksel, paling kecil 200 x 200. Memanjang 1200 x 300, tingginya paling kecil 96.'],
  ['Bentuk', 'Persegi, atau memanjang sampai 6 kali tingginya.'],
  ['Latar', 'Sebaiknya transparan. Latar polos dibuat transparan otomatis.'],
  ['Warna', 'Terbaca di latar putih, karena menu dan slip gaji berlatar terang.'],
];

const urlOf = (blob) => blob && URL.createObjectURL(blob);

export default settingsPage('logo', {
  load: () => ({}),

  view: (data, ctx, parts) => html`<form data-do="simpan" data-input="lihat" novalidate><div class="columns is-flush"><div>
      ${section('Nama', 'Tampil di menu, layar masuk, tab browser, dan pesan aktivasi.', field({ name: 'name', label: 'Nama Aplikasi', value: app.settings.app_name, required: true, maxlength: 40 }))}
      ${section('Logo', 'Nama perusahaan diatur di Perusahaan Dan Lokasi.', html`<label class="upload is-big">${icon('image')}<span><b>Pilih Logo, Atau Seret Ke Sini</b><small class="muted">PNG transparan 512 x 512 piksel memberi hasil terbaik.</small></span><input type="file" accept="${LOGO_ACCEPT}" data-change="logo"></label>
        ${parts.checks}`)}
      ${section('Ikon Tab Browser', 'Diambil sendiri dari logo. Ganti bila tampak terlalu kecil atau terpotong.', html`<label class="upload">${icon('image')}<span><b>Pilih Ikon Lain</b><small class="muted">Simbol perusahaan tanpa tulisan, berbentuk persegi.</small></span><input type="file" accept="${LOGO_ACCEPT}" data-change="ikon"></label>`)}</div>
    <div><div class="form-section"><header><h2>Hasilnya</h2></header><div class="brand-views">
        <figure><div class="brand-view"><div class="brand" data-view="menu"></div></div><figcaption>Menu</figcaption></figure>
        <figure><div class="brand-view is-dark"><div class="gate-brand" data-view="masuk"></div></div><figcaption>Layar Masuk</figcaption></figure>
        <figure><div class="brand-view is-tab" data-view="tab"></div><figcaption>Tab Browser</figcaption></figure>
        <figure><div class="brand-view is-paper" data-view="slip"></div><figcaption>Kop Slip Gaji Dan Cetakan</figcaption></figure></div>
      ${stamps(app.settings)}
      <p class="hint" style="margin-top:1.4rem">Ikon di layar utama HP Android memakai file assets/img/icon-192.png, icon-512.png, dan icon-maskable.png. Timpa ketiganya bila ingin ikut diganti.</p></div></div></div>
    <div class="form-foot">${app.settings.logo_path && html`<button type="button" class="btn btn-danger" data-do="bawaan">Kembalikan Logo Bawaan</button>`}<span class="grow"></span><button class="btn">Simpan Logo Dan Nama</button></div></form>`,

  parts: {
    checks({ logo }) {
      const found = new Map(logo?.checks.map(([ok, rule, text]) => [rule, { ok, text }]));
      return html`<ul class="checks" style="margin-top:1.4rem">${RULES.map(([rule, text]) => {
        const result = found.get(rule);
        return html`<li class="${result && (result.ok ? 'ok' : 'bad')}">${icon(result ? (result.ok ? 'check-circle' : 'x-circle') : 'circle')}<span><b>${rule}</b><small>${text}</small>${result && html`<small><b>${result.text}.</b></small>`}</span></li>`;
      })}</ul>`;
    },
  },

  ready(root, data) {
    show(root, data);
    return () => [data.logo?.url, data.icon?.url].filter(Boolean).forEach((url) => URL.revokeObjectURL(url));
  },

  actions: {
    lihat: (form, ctx) => show(ctx.root, ctx.data),
    async logo(input, ctx) {
      const result = await pick(input);
      if (!result) return;
      ctx.data.logo = { ...result, url: urlOf(result.logo) };
      ctx.data.icon = result.icon && { blob: result.icon, url: urlOf(result.icon) };
      ctx.part('checks');
      show(ctx.root, ctx.data);
      if (!result.ok) toast('Logo ini belum memenuhi syarat. Lihat tanda silang di daftar.', { error: true });
    },
    async ikon(input, ctx) {
      const result = await pick(input);
      if (!result?.ok || result.wide) {
        if (result) toast('Ikon harus persegi. Pakai simbolnya saja, tanpa tulisan.', { error: true });
        return;
      }
      ctx.data.icon = { blob: result.icon, url: urlOf(result.icon) };
      show(ctx.root, ctx.data);
    },
    async simpan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      const { logo, icon: mark } = ctx.data;
      if (logo && !logo.ok) {
        toast('Pilih logo yang memenuhi syarat dulu.', { error: true });
        return;
      }
      const weak = logo?.checks.filter(([ok]) => !ok).map(([, rule, text]) => `${rule}: ${text.toLowerCase()}`) ?? [];
      if (weak.length && !await confirmDialog({ title: 'Tetap Pakai Logo Ini?', body: `Ada syarat yang belum terpenuhi. ${weak.join('. ')}.`, yes: 'Tetap Pakai' })) return;
      await saveBrand({ name: d.name, logo: logo && { blob: logo.logo, wide: logo.wide }, icon: mark?.blob });
      toast('Logo dan nama disimpan.');
      await ctx.reload();
    },
    async bawaan(el, ctx) {
      if (!await confirmDialog({ title: 'Kembalikan Logo Bawaan?', body: 'Logo perusahaan dihapus dari menu, layar masuk, dan slip gaji.', yes: 'Kembalikan', danger: true })) return;
      await saveBrand({ name: app.settings.app_name, reset: true });
      toast('Logo bawaan dipakai lagi.');
      await ctx.reload();
    },
  },
});

function pick(input) {
  const [file] = input.files;
  input.value = '';
  return file ? readLogo(file) : null;
}

/** Gambar ulang keempat pratinjau dari isian yang sedang tampil */
function show(root, { logo, icon: mark }) {
  const s = app.settings;
  const name = readForm($('form', root)).name || s.app_name;
  const draft = logo?.ok ? logo.url : undefined;
  const wide = draft ? logo.wide : s.logo_wide;
  const shown = { ...s, app_name: name, logo_wide: wide };
  brandMark($('[data-view="menu"]', root), shown, { draft });
  brandMark($('[data-view="masuk"]', root), shown, { draft, dark: true });
  const small = mark?.url ?? (s.icon_path ? brandUrl(s.icon_path) : 'assets/img/logo.svg');
  paint($('[data-view="tab"]', root), html`<span><img src="${small}" alt="">${name}</span>`);
  paint($('[data-view="slip"]', root), letterhead('', { ...shown, draft }));
}
