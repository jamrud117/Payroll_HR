// Daftar template persetujuan dan cara memeriksanya untuk satu karyawan

import { $, html } from '../../core/dom.js';
import { isSuper } from '../../core/store.js';
import { people, signer } from '../../domain/identity.js';
import { flowDirectory, flowKinds, kindText, listFlows, previewFlow, stepsText, targetText } from '../../services/flows.js';
import { readForm, select } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { notice, pill } from '../../ui/parts.js';
import { settingsPage } from './layout.js';

export default settingsPage('persetujuan', {
  tables: [],

  async load() {
    const [flows, directory] = await Promise.all([listFlows(), flowDirectory()]);
    return { flows, ...directory };
  },

  view: ({ flows, employees, nameOf }, ctx, parts) => html`<div class="columns is-roomy">
    <section class="section"><div class="section-head"><div><h2>Template Persetujuan</h2><p>Menentukan siapa yang menyetujui setiap pengajuan.</p></div>${isSuper() && html`<a class="btn btn-quiet btn-sm" href="#/pengaturan/persetujuan/baru">${icon('plus')}Tambah Template</a>`}</div>
      ${!isSuper() && html`<div style="margin-bottom:1.6rem">${notice(html`Hanya Super Admin yang bisa mengubahnya: ${employees.filter((e) => e.is_super).map((e) => e.full_name).join(', ')}.`, { name: 'lock' })}</div>`}
      <div class="list">${flows.map((f) => {
        const body = html`<span class="row-icon">${icon('flow')}</span><span class="row-main"><b>${f.name}</b><small>${kindText(f.kinds)}, untuk ${targetText(f, nameOf)}.</small><small>Disetujui ${stepsText(f.steps, nameOf)}.</small>${(f.changed_by ?? f.made_by) && html`<small>${f.changed_by ? 'Diubah' : 'Dibuat'} ${signer(f.changed_by ?? f.made_by)}.</small>`}</span>
          <span class="row-tags">${f.built_in && pill('Bawaan')}${!f.is_active && pill('Nonaktif', 'alfa')}</span>`;
        return isSuper() ? html`<a class="row is-tagged" href="#/pengaturan/persetujuan/${f.id}">${body}${icon('right')}</a>` : html`<div class="row is-tagged">${body}</div>`;
      })}</div></section>
    <section class="section"><div class="section-head"><div><h2>Cek Alur</h2><p>Lihat siapa yang akan memutuskan, sebelum ada yang mengajukan.</p></div></div>
      <form class="grid" data-change="cek" novalidate>${select({ name: 'employee', label: 'Bila Yang Mengajukan', value: ctx.state.employee, options: [['', 'Pilih Karyawan'], ...employees.map((e) => [e.id, `${e.full_name}${e.department ? `, ${e.department}` : ''}`])], span: 6 })}
        ${select({ name: 'kind', label: 'Jenisnya', value: ctx.state.kind, options: flowKinds(), span: 6 })}</form>
      ${parts.result}
      <ul class="tips" style="margin-top:2.4rem"><li>Bila satu pengajuan cocok dengan beberapa template, yang dipakai yang paling khusus: per karyawan, lalu peran, lalu seksi, departemen, dan divisinya, lalu semua karyawan.</li>
        <li>Atasan Langsung adalah atasan terdekat di unitnya. Bila seksinya tidak punya atasan, dipakai atasan departemen, lalu divisi.</li><li>Tahap yang orangnya tidak ada dilewati. Bila semuanya kosong, HR yang memutuskan.</li><li>Pengajuan yang sudah terkirim tetap memakai alur saat dikirim.</li></ul></section></div>`,

  parts: {
    result({ result }) {
      if (!result) return '';
      return html`<div class="section-head" style="margin-top:2.2rem"><h3>Template ${result.template}</h3></div><ol class="trail">${result.steps.map((s) => html`<li class="${s.people.length ? 'is-now' : 'is-off'}"><span class="trail-mark">${icon(s.people.length ? 'approve' : 'minus', 'icon-sm')}</span>
        <div><b>${s.name}</b><p>${s.people.length ? html`${s.mode === 'all' && 'Semuanya: '}${people(s.people, s.mode)}` : 'Dilewati, belum ada orangnya'}</p></div></li>`)}</ol>`;
    },
  },

  ready: (root, data, ctx) => check(ctx),

  actions: { cek: (form, ctx) => check(ctx) },
});

async function check(ctx) {
  const { employee, kind } = readForm($('form', ctx.root));
  Object.assign(ctx.state, { employee, kind });
  ctx.data.result = employee ? await previewFlow(employee, kind) : null;
  if (ctx.state.employee === employee && ctx.state.kind === kind && ctx.root.isConnected) ctx.part('result');
}
