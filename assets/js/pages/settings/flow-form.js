// Menyusun satu template: untuk pengajuan apa, untuk siapa, dan tahap persetujuannya

import { $, html } from '../../core/dom.js';
import { AppError } from '../../core/api.js';
import { app, isSuper } from '../../core/store.js';
import { approverChoices, deleteFlow, flowDirectory, flowKinds, isApprover, listFlows, ROLE_TARGETS, saveFlow } from '../../services/flows.js';
import { confirmDialog, formDialog } from '../../ui/dialog.js';
import { checkedValues, field, section, select, toggle, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty, notice } from '../../ui/parts.js';
import { employeePicker } from '../../ui/picker.js';
import { toast } from '../../ui/toast.js';
import { stamps } from '../../ui/trail.js';
import { unitLabel } from '../../ui/unit.js';
import { settingsPage } from './layout.js';

const SCOPES = [['all', 'Semua Karyawan'], ['department', 'Unit Tertentu'], ['role', 'Peran Tertentu'], ['employee', 'Karyawan Tertentu']];
const MODES = [['any', 'Cukup Salah Satu'], ['all', 'Semuanya Harus Setuju']];
const MAX_STEPS = 6;
const BLANK = { name: '', kinds: [], scope: 'department', targets: [], is_active: true, steps: [{ name: 'Atasan', mode: 'any', approvers: [{ type: 'manager' }] }, { name: 'HR', mode: 'any', approvers: [{ type: 'hr' }] }] };

const chip = (type, name, value, label, checked, change) => html`<label class="chip"><input type="${type}" name="${name}" value="${value}" ${checked && 'checked'} data-change="${change}">${label}</label>`;

export default settingsPage('persetujuan', {
  async load({ params }) {
    const [flows, directory] = await Promise.all([listFlows(), flowDirectory()]);
    const flow = params.id === 'baru' ? BLANK : flows.find((f) => f.id === params.id);
    return { flow, draft: flow && structuredClone(flow), ...directory };
  },

  view({ flow, draft }, ctx, parts) {
    if (!draft || !isSuper()) return empty(draft ? 'Hanya Untuk Super Admin' : 'Template Tidak Ditemukan', '', { name: 'flow', action: html`<a class="btn btn-quiet" href="#/pengaturan/persetujuan">Ke Daftar Template</a>` });
    return html`<form data-do="simpan" novalidate>
      <a class="crumb" href="#/pengaturan/persetujuan">${icon('back', 'icon-sm')}Template Persetujuan</a>
      <div class="section-head"><h2>${flow.id ? flow.name : 'Template Baru'}</h2>${flow.id && !flow.built_in && html`<button type="button" class="btn btn-danger btn-sm" data-do="hapus">${icon('trash')}Hapus</button>`}</div>
      ${flow.built_in && html`<div style="margin-bottom:1.8rem">${notice('Template bawaan dipakai bila tidak ada template lain yang cocok. Tahapnya bisa diubah, sasarannya tetap.', { name: 'info' })}</div>`}
      <div class="columns is-roomy is-flush"><div>
        ${section('Dipakai Untuk', '', html`<div class="stack">
          ${field({ name: 'name', label: 'Nama Template', value: draft.name, required: true, maxlength: 80, placeholder: 'Contoh: Izin Bagian Management' })}
          ${!flow.built_in && html`${parts.kinds}${parts.targets}${toggle({ name: 'is_active', label: 'Aktif', checked: draft.is_active })}`}</div>`)}</div>
      <div>${section('Tahap Persetujuan', 'Diputuskan berurutan dari atas. Penolakan di tahap mana pun menghentikan pengajuan.', parts.steps)}${stamps(flow)}</div></div>
      <div class="form-foot"><a class="btn btn-quiet" href="#/pengaturan/persetujuan">Batal</a><button class="btn">Simpan Template</button></div></form>`;
  },

  parts: {
    kinds: ({ draft }) => html`<div class="field"><span class="label">Jenis Pengajuan</span><div class="chips">
      ${chip('checkbox', 'semua', 'ya', 'Semua Izin, Cuti, Lembur, Dan Koreksi', !draft.kinds.length, 'semuaJenis')}
      ${flowKinds().map(([code, label]) => chip('checkbox', 'kind', code, label, draft.kinds.includes(code), 'jenis'))}</div></div>`,

    targets({ draft, employees }) {
      return html`<div class="stack">${select({ name: 'scope', label: 'Berlaku Untuk', value: draft.scope, options: SCOPES, change: 'sasaran' })}
        ${draft.scope === 'department' && (app.units.size ? html`<div class="chips">${[...app.units.values()].map((u) => chip('checkbox', 'target', u.id, unitLabel(u), draft.targets.includes(u.id), 'pilih'))}</div><p class="hint">Berlaku juga untuk semua unit di dalamnya.</p>` : html`<p class="hint">Belum ada unit. Susun dulu di Pengaturan, Struktur Organisasi.</p>`)}
        ${draft.scope === 'role' && html`<div class="chips">${Object.entries(ROLE_TARGETS).map(([key, label]) => chip('checkbox', 'target', key, label, draft.targets.includes(key), 'pilih'))}</div>`}
        ${draft.scope === 'employee' && html`<div data-change="pilih">${employeePicker({ name: 'target', employees, selected: draft.targets })}</div>`}</div>`;
    },

    steps: ({ draft, nameOf }) => html`<ol class="step-list">${draft.steps.map((s, i) => html`<li>
      <div class="step-head"><i>${i + 1}</i><input class="input" value="${s.name}" maxlength="40" aria-label="Nama Tahap ${i + 1}" data-input="namaTahap" data-step="${i}">
        <button type="button" class="icon-btn" data-do="naik" data-step="${i}" aria-label="Naikkan Tahap ${i + 1}" ${!i && 'disabled'}>${icon('up')}</button><button type="button" class="icon-btn" data-do="turun" data-step="${i}" aria-label="Turunkan Tahap ${i + 1}" ${i === draft.steps.length - 1 && 'disabled'}>${icon('down')}</button>
        <button type="button" class="icon-btn" data-do="buang" data-step="${i}" aria-label="Hapus Tahap ${i + 1}" ${draft.steps.length === 1 && 'disabled'}>${icon('trash')}</button></div>
      <div class="chips">${approverChoices().map((c) => html`<label class="chip"><input type="checkbox" value="${c.type}" data-level="${c.level}" ${s.approvers.some((a) => isApprover(a, c)) && 'checked'} data-change="penyetuju" data-step="${i}">${c.label}</label>`)}
        ${s.approvers.filter((a) => a.type === 'person').map((a) => html`<button type="button" class="chip" aria-pressed="true" data-do="lepas" data-step="${i}" data-id="${a.id}" aria-label="Lepas ${nameOf.get(a.id)}">${nameOf.get(a.id) ?? 'Sudah Keluar'}${icon('close', 'icon-sm')}</button>`)}
        <button type="button" class="chip" data-do="orang" data-step="${i}">${icon('plus', 'icon-sm')}Pilih Orang</button></div>
      ${s.approvers.length > 1 && html`<div class="chips">${MODES.map(([value, label]) => html`<label class="chip is-small"><input type="radio" name="mode-${i}" value="${value}" ${s.mode === value && 'checked'} data-change="cara" data-step="${i}">${label}</label>`)}</div>`}</li>`)}</ol>
      ${draft.steps.length < MAX_STEPS && html`<p style="margin-top:1.4rem"><button type="button" class="btn btn-quiet btn-sm" data-do="tambah">${icon('plus')}Tambah Tahap</button></p>`}`,
  },

  actions: {
    semuaJenis(el, { data: { draft }, part }) {
      draft.kinds = [];
      part('kinds');
    },
    jenis(el, ctx) {
      ctx.data.draft.kinds = checkedValues(ctx.root, 'kind');
      ctx.part('kinds');
    },
    sasaran(el, { data: { draft }, part }) {
      Object.assign(draft, { scope: el.value, targets: [] });
      part('targets');
    },
    pilih(el, ctx) {
      ctx.data.draft.targets = checkedValues(ctx.root, 'target');
    },
    namaTahap(el, { data: { draft } }) {
      draft.steps[+el.dataset.step].name = el.value;
    },
    penyetuju: (el, ctx) => editStep(ctx, el, (s) => {
      const choice = { type: el.value, level: +el.dataset.level || undefined };
      s.approvers = el.checked ? [...s.approvers, choice] : s.approvers.filter((a) => !isApprover(a, choice));
    }),
    cara: (el, ctx) => editStep(ctx, el, (s) => { s.mode = el.value; }),
    lepas: (el, ctx) => editStep(ctx, el, (s) => { s.approvers = s.approvers.filter((a) => a.id !== el.dataset.id); }),
    async orang(el, ctx) {
      const step = ctx.data.draft.steps[+el.dataset.step];
      const chosen = step.approvers.filter((a) => a.type === 'person').map((a) => a.id);
      const result = await formDialog({
        title: 'Siapa Yang Menyetujui', body: 'Hanya yang akunnya sudah aktif yang bisa memutuskan.', yes: 'Pakai Pilihan Ini',
        fields: employeePicker({ name: 'orang', employees: ctx.data.employees.filter((e) => e.user_id || chosen.includes(e.id)), selected: chosen, required: false }),
      });
      if (!result) return;
      const ids = checkedValues(result.form, 'orang');
      editStep(ctx, el, (s) => { s.approvers = [...s.approvers.filter((a) => a.type !== 'person'), ...ids.map((id) => ({ type: 'person', id }))]; });
    },
    naik: (el, ctx) => move(ctx, +el.dataset.step, -1),
    turun: (el, ctx) => move(ctx, +el.dataset.step, 1),
    buang(el, { data: { draft }, part }) {
      draft.steps.splice(+el.dataset.step, 1);
      part('steps');
    },
    tambah(el, { data: { draft }, part, root }) {
      draft.steps.push({ name: `Tahap ${draft.steps.length + 1}`, mode: 'any', approvers: [] });
      part('steps');
      $('.step-list li:last-child .input', root).select();
    },
    async simpan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      const { draft } = ctx.data;
      if (draft.scope !== 'all' && !draft.targets.length) throw new AppError('Pilih siapa saja yang memakai template ini.');
      const bare = draft.steps.findIndex((s) => !s.approvers.length);
      if (bare >= 0) throw new AppError(`Tahap ${bare + 1} belum punya orang yang menyetujui.`);
      await saveFlow({ id: draft.id, name: d.name, kinds: draft.kinds, scope: draft.scope, targets: draft.targets, steps: draft.steps, is_active: d.is_active ?? true });
      toast(`Template ${d.name} disimpan. Berlaku untuk pengajuan berikutnya.`);
      ctx.go('/pengaturan/persetujuan');
    },
    async hapus(el, ctx) {
      const { flow } = ctx.data;
      if (!await confirmDialog({ title: `Hapus ${flow.name}?`, body: 'Pengajuan yang sudah terkirim tetap memakai alur lamanya. Yang berikutnya memakai template lain yang cocok.', yes: 'Hapus', danger: true })) return;
      await deleteFlow(flow.id);
      toast('Template dihapus.');
      ctx.go('/pengaturan/persetujuan');
    },
  },
});

function editStep(ctx, el, change) {
  change(ctx.data.draft.steps[+el.dataset.step]);
  ctx.part('steps');
}
function move({ data: { draft }, part }, at, by) {
  const [step] = draft.steps.splice(at, 1);
  draft.steps.splice(at + by, 0, step);
  part('steps');
}
