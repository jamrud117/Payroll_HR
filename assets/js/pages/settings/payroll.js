// Aturan penggajian. Setiap aturan berlaku mulai bulan tertentu sampai ada aturan yang lebih baru,
// jadi perubahan peraturan pemerintah cukup dibuat sebagai aturan baru dan gaji bulan lama tidak ikut berubah.

import { $, html } from '../../core/dom.js';
import { thisMonth } from '../../core/clock.js';
import { addMonths } from '../../core/date.js';
import { decimal, monthLong } from '../../core/format.js';
import { isCustom, OFFICIAL, setAt, valueAt } from '../../domain/rules.js';
import { listFullEmployees } from '../../services/employees.js';
import { deleteRules, listRules, rulesAt, saveRules } from '../../services/rules.js';
import { confirmDialog, formDialog } from '../../ui/dialog.js';
import { field, optionList, parseMoney, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { toast } from '../../ui/toast.js';
import { stamps } from '../../ui/trail.js';
import { settingsPage } from './layout.js';
import { attendance, bpjs, overtime, period, wage } from './rules/basics.js';
import { componentActions, components } from './rules/components.js';
import { tax, taxActions, taxChecks } from './rules/tax.js';
import { trial, trialResult } from './rules/trial.js';

const TABS = {
  komponen: ['Komponen', components], lembur: ['Lembur', overtime], kehadiran: ['Kehadiran', attendance], bpjs: ['BPJS', bpjs], pajak: ['Pajak', tax],
  upah: ['Upah Minimum Dan THR', wage], periode: ['Periode Dan Slip', period], coba: ['Coba Hitung', trial],
};
const tabOf = ({ bagian }) => (bagian in TABS ? bagian : 'komponen');

export default settingsPage('penggajian', {
  async load(ctx) {
    const [versions, employees] = await Promise.all([listRules({ fresh: true }), listFullEmployees()]);
    const current = rulesAt(versions, `${thisMonth()}-01`);
    const version = versions.find((v) => v.start_month === ctx.state.month) ?? current;
    // Perubahan yang belum disimpan ditahan saat data dimuat ulang atau bagiannya berganti
    const draft = ctx.data?.dirty && ctx.data.version.start_month === version.start_month ? ctx.data.draft : structuredClone(version.rules);
    ctx.changed = () => {
      ctx.data.dirty = true;
      const note = $('[data-dirty]', ctx.root);
      if (note) note.hidden = false;
    };
    const keep = ctx.data ? { component: ctx.data.component, example: ctx.data.example, trial: ctx.data.trial, dirty: ctx.data.dirty && draft === ctx.data.draft } : {};
    return { ...keep, versions, version, current, draft, employees: employees.filter((e) => e.status === 'active' && +e.salary.basic_salary > 0) };
  },

  view(data, { query }, parts) {
    const { versions, version, current, draft, dirty } = data;
    const tab = tabOf(query);
    const next = versions[versions.indexOf(version) + 1];
    return html`<form data-do="simpan" novalidate>
      <div class="section-head"><div><h2>Aturan Penggajian</h2><p>Dipakai untuk gaji ${monthLong(version.start_month)} ${next ? `sampai ${monthLong(addMonths(next.start_month, -1))}` : 'dan seterusnya'}.</p></div>
        <div class="filters" style="margin:0"><select class="input" aria-label="Berlaku Mulai Gaji" data-change="versi">${optionList([...versions].reverse().map((v) => [v.start_month, `Mulai ${monthLong(v.start_month)}${v === current ? ', Berlaku Sekarang' : ''}`]), version.start_month)}</select>
          <button type="button" class="btn btn-quiet" data-do="baru">${icon('plus')}Aturan Baru</button>${version !== versions[0] && html`<button type="button" class="icon-btn" data-do="hapus" aria-label="Hapus Aturan ${monthLong(version.start_month)}">${icon('trash')}</button>`}</div></div>
      <div class="tabs">${Object.entries(TABS).map(([key, [label]]) => html`<button type="button" data-do="bagian" data-value="${key}" aria-pressed="${key === tab}">${label}</button>`)}</div>
      ${TABS[tab][1](draft, data, parts)}
      ${tab !== 'coba' && stamps(version, { made: 'Aturan ini dibuat' })}
      ${!data.component && html`<div class="form-foot"><span class="muted" data-dirty ${!dirty && 'hidden'}>Ada perubahan yang belum disimpan.</span><button class="btn">Simpan Aturan ${monthLong(version.start_month)}</button></div>`}</form>`;
  },

  parts: { trial: trialResult },

  ready(root) {
    $('.tabs [aria-pressed="true"]', root)?.scrollIntoView({ inline: 'center', block: 'nearest' });
  },

  actions: {
    ...componentActions,
    ...taxActions,

    /** Satu isian berubah: namanya adalah letak nilainya di aturan */
    isi(el, ctx) {
      const { draft } = ctx.data;
      const before = valueAt(draft, el.name);
      const raw = el.type === 'checkbox' ? el.checked : 'money' in el.dataset ? parseMoney(el.value) : el.value;
      setAt(draft, el.name, typeof before === 'number' ? Number(raw) || 0 : raw);
      ctx.changed();
      const path = el.name.replace(/\.\d+\.\d$/, '');
      $(`[data-law="${path}"]`, ctx.root)?.classList.toggle('is-custom', isCustom(draft, path));
      if (el.name === 'attendance.late') ctx.draw();
    },
    resmi(el, ctx) {
      setAt(ctx.data.draft, el.dataset.path, structuredClone(valueAt(OFFICIAL, el.dataset.path)));
      ctx.changed();
      ctx.draw();
    },
    tambahJenjang(el, ctx) {
      const tiers = valueAt(ctx.data.draft, el.dataset.path);
      tiers.splice(-1, 0, [1, tiers.at(-1)[1]]);
      ctx.changed();
      ctx.draw();
    },
    buangJenjang(el, ctx) {
      valueAt(ctx.data.draft, el.dataset.path).splice(+el.dataset.index, 1);
      ctx.changed();
      ctx.draw();
    },
    coba(el, ctx) {
      ctx.data.trial = { ...ctx.data.trial, [el.name.slice(5)]: el.value };
      ctx.part('trial');
    },

    bagian(el, ctx) {
      if (!validate($('form', ctx.root), taxChecks)) return null;
      ctx.data.component = null;
      return ctx.setQuery({ bagian: el.dataset.value });
    },
    async versi(el, ctx) {
      if (ctx.data.dirty && !await confirmDialog({ title: 'Buang Perubahan?', body: 'Perubahan pada aturan ini belum disimpan.', yes: 'Buang', danger: true })) {
        el.value = ctx.data.version.start_month;
        return;
      }
      ctx.state.month = el.value;
      Object.assign(ctx.data, { dirty: false, component: null });
      await ctx.reload();
    },
    async baru(el, ctx) {
      const { versions, draft } = ctx.data;
      const result = await formDialog({
        title: 'Aturan Baru', body: 'Isinya disalin dari aturan yang sedang tampil, lalu Anda ubah seperlunya. Gaji bulan-bulan sebelumnya tetap memakai aturan lama.', yes: 'Buat Aturan',
        fields: field({ name: 'month', type: 'month', label: 'Mulai Gaji Bulan', value: addMonths(versions.at(-1).start_month > `${thisMonth()}-01` ? versions.at(-1).start_month : thisMonth(), 1), required: true }),
      });
      if (!result) return;
      const { month } = result.data;
      if (versions.some((v) => v.start_month.startsWith(month))) {
        toast(`Aturan mulai ${monthLong(month)} sudah ada. Pilih di daftar.`, { error: true });
        return;
      }
      await saveRules(month, draft);
      ctx.state.month = `${month}-01`;
      Object.assign(ctx.data, { dirty: false, component: null });
      toast(`Aturan mulai ${monthLong(month)} dibuat.`);
      await ctx.reload();
    },
    async hapus(el, ctx) {
      const { version } = ctx.data;
      if (!await confirmDialog({ title: `Hapus Aturan ${monthLong(version.start_month)}?`, body: 'Gaji mulai bulan itu kembali memakai aturan sebelumnya. Slip yang sudah ditutup tidak berubah.', yes: 'Hapus', danger: true })) return;
      await deleteRules(version.start_month);
      ctx.state.month = null;
      ctx.data.dirty = false;
      toast('Aturan dihapus.');
      await ctx.reload();
    },
    async simpan(form, ctx) {
      if (!validate(form, taxChecks)) return;
      const { version, draft } = ctx.data;
      if (draft.tax.policy === 'dtp2027' && version.rules.tax.policy !== 'dtp2027'
        && !await confirmDialog({ title: 'Pakai Kebijakan Yang Belum Terbit?', body: `PPh 21 karyawan dengan bruto sampai Rp${decimal(10)} juta sebulan akan ditulis ditanggung pemerintah. Pastikan peraturan menterinya sudah keluar.`, yes: 'Tetap Pakai' })) return;
      await saveRules(version.start_month, draft);
      ctx.data.dirty = false;
      toast('Aturan disimpan. Periode yang masih draf perlu dihitung ulang.');
      await ctx.reload();
    },
  },
});
