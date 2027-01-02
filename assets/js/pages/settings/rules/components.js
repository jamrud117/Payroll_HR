// Komponen slip: urutan, nama, dan cara menghitung setiap pendapatan dan potongan

import { $, html } from '../../../core/dom.js';
import { AppError } from '../../../core/api.js';
import { decimal } from '../../../core/format.js';
import { compileFormula } from '../../../domain/formula.js';
import { FORMULA_NAMES } from '../../../domain/payroll.js';
import { OFFICIAL, PER } from '../../../domain/rules.js';
import { confirmDialog } from '../../../ui/dialog.js';
import { checkedValues, field, money, section, select, textarea, toggle, validate } from '../../../ui/form.js';
import { icon } from '../../../ui/icon.js';
import { pill } from '../../../ui/parts.js';

const GROUPS = { income: 'Pendapatan', deduction: 'Potongan' };
const DAYS = { hadir: 'Hadir', setengah_hari: 'Setengah Hari', dinas: 'Dinas Luar', training: 'Training', libur: 'Masuk Di Hari Libur' };
const METHODS = [
  ['monthly', 'Tetap Setiap Bulan'], ['daily', 'Nilai Sehari Dikali Hari Masuk'], ['premium', 'Tetap Setiap Bulan, Bisa Hangus'], ['formula', 'Rumus Sendiri'], ['manual', 'Diisi HR Di Slip'],
];
const BLANK = { key: '', label: '', note: '', group: 'income', active: true, tax: true, method: 'monthly', amount: 0 };
const isOwn = (c) => !OFFICIAL.components.some((x) => x.key === c.key);

const lower = (names) => names.join(', ').toLowerCase();
/** Cara menghitungnya dalam satu kalimat */
export const explain = (c) => ({
  monthly: () => `Tetap setiap bulan${c.fixed && c.key !== 'basicSalary' ? ', termasuk tunjangan tetap' : ''}`,
  daily: () => `Nilai sehari dikali hari ${lower(c.days.map((d) => DAYS[d]))}`,
  premium: () => `Tetap setiap bulan${c.void_absent || c.void_late ? `, hangus bila ${[c.void_absent && 'alfa', c.void_late && 'telat'].filter(Boolean).join(' atau ')}` : ''}`,
  formula: () => `Rumus: ${c.formula}`,
  manual: () => 'Diisi HR di slip',
  system: () => 'Dihitung aplikasi dari bagian lain aturan ini',
}[c.method]());

const sample = { nilai: 15000, gaji_pokok: 3200000, upah_tetap: 3400000, upah_sehari: 161905, hari_kerja: 22, hari_kerja_penuh: 22, hadir: 21, setengah_hari: 0, dinas: 1, training: 0, izin: 0, sakit: 0, cuti: 0, alfa: 0, telat: 1, menit_telat: 12, jam_lembur: 10, jam_lembur_libur: 4, masa_kerja: 18 };

/** Hasil contoh sebuah rumus, atau pesan salahnya */
function tryFormula(text) {
  if (!text?.trim()) return { error: 'Tulis rumusnya.' };
  try {
    return { value: compileFormula(text, Object.keys(FORMULA_NAMES))(sample) };
  } catch (error) {
    return { error: error.message };
  }
}

const row = (c, i, list) => html`<div class="row is-tagged"><span class="row-main"><b>${c.label}</b><small>${[c.note, explain(c)].filter(Boolean).join('. ')}</small></span>
  <span class="row-tags">${!c.active && pill('Nonaktif', 'alfa')}${isOwn(c) && pill('Buatan Sendiri', 'dinas')}${c.fixed && c.key !== 'basicSalary' && pill('Tunjangan Tetap')}${c.group === 'income' && c.tax === false && pill('Tidak Kena Pajak')}</span>
  <span class="row-buttons"><button type="button" class="icon-btn" data-do="geser" data-key="${c.key}" data-by="-1" aria-label="Naikkan ${c.label}" ${!i && 'disabled'}>${icon('up')}</button><button type="button" class="icon-btn" data-do="geser" data-key="${c.key}" data-by="1" aria-label="Turunkan ${c.label}" ${i === list.length - 1 && 'disabled'}>${icon('down')}</button>
    <button type="button" class="icon-btn" data-do="komponen" data-key="${c.key}" aria-label="Ubah ${c.label}">${icon('edit')}</button></span></div>`;

export function components(rules, { component }) {
  if (component) return editor(component);
  return html`<div class="columns is-roomy is-flush">${Object.entries(GROUPS).map(([group, title]) => {
    const list = rules.components.filter((c) => c.group === group);
    return html`<section class="section"><div class="section-head"><div><h2>${title}</h2><p>Urutannya sama dengan di slip.</p></div><button type="button" class="btn btn-quiet btn-sm" data-do="komponen" data-group="${group}">${icon('plus')}Tambah</button></div>
      <div class="list">${list.map(row)}</div></section>`;
  })}</div>`;
}

function editor(c) {
  const system = c.method === 'system';
  const income = c.group === 'income';
  return html`<button type="button" class="crumb link" data-do="tutupKomponen">${icon('back', 'icon-sm')}Semua Komponen</button>
    <div class="section-head"><h2>${c.key ? c.label : `${GROUPS[c.group]} Baru`}</h2>${c.key && isOwn(c) && html`<button type="button" class="btn btn-danger btn-sm" data-do="hapusKomponen">${icon('trash')}Hapus</button>`}</div>
    <div class="columns is-roomy is-flush" data-change="ubahKomponen"><div>${section('Di Slip', '', html`<div class="grid">
        ${field({ name: 'k.label', label: 'Nama', value: c.label, required: true, maxlength: 40, span: 6 })}
        ${field({ name: 'k.note', label: 'Keterangan', value: c.note, maxlength: 60, span: 6, optional: true, help: 'Tertulis kecil di samping namanya, dan menjadi nama isian di data karyawan.' })}</div>
        <div style="margin-top:1rem">${c.key !== 'basicSalary' && toggle({ name: 'k.active', label: 'Dipakai', checked: c.active })}
          ${income && toggle({ name: 'k.tax', label: 'Kena Pajak', checked: c.tax !== false, help: 'Ikut dihitung sebagai penghasilan bruto untuk PPh 21.' })}
          ${!income && !system && toggle({ name: 'k.wage', label: 'Mengurangi Penghasilan Kena Pajak', checked: Boolean(c.wage), help: 'Untuk potongan karena tidak bekerja, misalnya alfa. Cicilan atau pinjaman tidak mengurangi pajak.' })}
          ${income && c.method === 'monthly' && c.key !== 'basicSalary' && toggle({ name: 'k.fixed', label: 'Tunjangan Tetap', checked: Boolean(c.fixed), help: 'Dibayar teratur tanpa melihat kehadiran. Ikut menjadi dasar lembur, BPJS, THR, dan potongan harian.' })}</div>`)}</div>
      <div>${section('Cara Menghitung', system ? 'Komponen ini dihitung aplikasi dari bagian Lembur, Kehadiran, BPJS, atau Pajak.' : '', !system && html`<div class="stack">
        ${c.key !== 'basicSalary' && select({ name: 'k.method', label: 'Cara', value: c.method, options: METHODS })}
        ${c.method === 'daily' && html`<div class="field"><span class="label">Hari Yang Dihitung</span><div class="chips">${Object.entries(DAYS).map(([key, label]) => html`<label class="chip"><input type="checkbox" name="k.day" value="${key}" ${c.days?.includes(key) && 'checked'}>${label}</label>`)}</div></div>`}
        ${c.method === 'premium' && html`<div>${toggle({ name: 'k.void_absent', label: 'Hangus Bila Alfa', checked: Boolean(c.void_absent) })}${toggle({ name: 'k.void_late', label: 'Hangus Bila Telat', checked: Boolean(c.void_late) })}</div>`}
        ${c.method === 'formula' && html`${textarea({ name: 'k.formula', label: 'Rumus', value: c.formula, rows: 2, maxlength: 300, placeholder: 'Contoh: nilai * min(hadir; 20)', input: 'rumus', help: 'Pakai + - * / dan kurung. Fungsinya min, max, bulat, bulat_bawah, bulat_atas, dan jika(syarat; hasil benar; hasil salah). Pisahkan isinya dengan titik koma.' })}
          <p class="hint" data-formula>${formulaText(c.formula)}</p>
          <details class="names"><summary>Nama Yang Bisa Dipakai</summary><dl>${Object.entries(FORMULA_NAMES).map(([name, text]) => html`<div><dt><button type="button" class="link" data-do="sisipkan" data-name="${name}">${name}</button></dt><dd>${text}</dd></div>`)}</dl></details>`}
        ${c.method in PER && !c.source && money({ name: 'k.amount', label: 'Nilai Bawaan', value: c.amount ?? 0, suffix: PER[c.method], help: 'Dipakai untuk karyawan yang nilainya belum diisi di data karyawannya.' })}</div>`)}</div></div>
    <p style="margin-top:2rem"><button type="button" class="btn" data-do="pakaiKomponen">${icon('check')}Pakai Perubahan Ini</button></p>`;
}

/** Hasil contoh yang ikut berubah selama rumusnya diketik */
function formulaText(text) {
  const { value, error } = tryFormula(text);
  return error ? `Belum bisa dihitung: ${error}` : `Contoh hasil: ${decimal(value)}, untuk nilai 15.000, hadir 21 hari, dinas 1 hari, telat 1 kali, dan lembur 10 jam.`;
}

/** Kunci baru dari namanya: 'Uang Transport' menjadi uang_transport */
function keyFor(label, rules) {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'komponen';
  const taken = new Set(rules.components.map((c) => c.key));
  let key = `x_${base}`;
  for (let n = 2; taken.has(key); n++) key = `x_${base}_${n}`;
  return key;
}

/** Salin isian form ke komponen yang sedang diubah */
function collect(ctx) {
  const { component: c } = ctx.data;
  const data = validate($('form', ctx.root));
  if (!data) return false;
  for (const name of ['label', 'note', 'active', 'tax', 'wage', 'fixed', 'method', 'void_absent', 'void_late', 'formula', 'amount']) {
    if (`k.${name}` in data) c[name] = data[`k.${name}`];
  }
  if (c.method === 'daily') {
    c.days = $('[name="k.day"]', ctx.root) ? checkedValues(ctx.root, 'k.day') : c.days ?? ['hadir', 'setengah_hari', 'dinas', 'training'];
  }
  if (c.method !== 'monthly') c.fixed = false;
  return true;
}

export const componentActions = {
  komponen(el, ctx) {
    const found = ctx.data.draft.components.find((c) => c.key === el.dataset.key);
    ctx.data.component = structuredClone(found ?? { ...BLANK, group: el.dataset.group });
    ctx.draw();
  },
  tutupKomponen(el, ctx) {
    ctx.data.component = null;
    ctx.draw();
  },
  geser(el, ctx) {
    const { components: all } = ctx.data.draft;
    const c = all.find((x) => x.key === el.dataset.key);
    const same = all.filter((x) => x.group === c.group);
    const other = same[same.indexOf(c) + Number(el.dataset.by)];
    const [a, b] = [all.indexOf(c), all.indexOf(other)];
    [all[a], all[b]] = [all[b], all[a]];
    ctx.changed();
    ctx.draw();
  },
  /** Cara hitung yang berbeda butuh isian yang berbeda, jadi form digambar ulang saat pilihannya berganti */
  ubahKomponen(el, ctx, event) {
    if (!['k.method', 'k.day'].includes(event.target.name)) return;
    if (collect(ctx)) ctx.draw();
    else ctx.data.component.method = event.target.value;
  },
  rumus(el, ctx) {
    $('[data-formula]', ctx.root).textContent = formulaText(el.value);
  },
  sisipkan(el, ctx) {
    const box = $('[name="k.formula"]', ctx.root);
    box.setRangeText(el.dataset.name, box.selectionStart, box.selectionEnd, 'end');
    box.focus();
    componentActions.rumus(box, ctx);
  },
  async hapusKomponen(el, ctx) {
    const { component: c, draft } = ctx.data;
    if (!await confirmDialog({ title: `Hapus ${c.label}?`, body: 'Komponen ini tidak dihitung lagi. Slip yang sudah terbit tidak berubah.', yes: 'Hapus', danger: true })) return;
    draft.components = draft.components.filter((x) => x.key !== c.key);
    ctx.data.component = null;
    ctx.changed();
    ctx.draw();
  },
  pakaiKomponen(el, ctx) {
    if (!collect(ctx)) return;
    const { component: c, draft } = ctx.data;
    if (c.method === 'daily' && !c.days.length) throw new AppError('Pilih hari yang dihitung.');
    if (c.method === 'formula') {
      const { error } = tryFormula(c.formula);
      if (error) throw new AppError(`Rumusnya belum benar. ${error}`);
    }
    if (c.key) draft.components = draft.components.map((x) => (x.key === c.key ? c : x));
    else {
      // Komponen baru masuk di atas yang dihitung aplikasi, supaya pendapatan tetap berkumpul di atas
      const at = draft.components.findIndex((x) => x.group === c.group && x.method === 'system');
      draft.components.splice(at < 0 ? draft.components.length : at, 0, { ...c, key: keyFor(c.label, draft) });
    }
    ctx.data.component = null;
    ctx.changed();
    ctx.draw();
  },
};
