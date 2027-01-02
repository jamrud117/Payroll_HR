// PPh Pasal 21: pilihan kebijakan lama dan baru, perbandingannya, dan kebijakan yang disusun sendiri

import { html } from '../../../core/dom.js';
import { decimal, number, rupiah } from '../../../core/format.js';
import { TAX_POLICIES, taxPolicies, taxPolicy } from '../../../domain/rules.js';
import { PTKP } from '../../../domain/status.js';
import { monthlyTax } from '../../../domain/tax.js';
import { confirmDialog } from '../../../ui/dialog.js';
import { field, money, parseMoney, section, select, textarea } from '../../../ui/form.js';
import { icon } from '../../../ui/icon.js';
import { notice } from '../../../ui/parts.js';
import { toast } from '../../../ui/toast.js';
import { choiceRule } from './inputs.js';

const AGE = { Lama: 'Kebijakan Lama', Baru: 'Kebijakan Baru' };
const nameOf = (p) => `${AGE[p.age] ?? 'Buatan Sendiri'}: ${p.name}${p.pending ? ' (Menunggu PMK Terbit)' : ''}`;
const isBuiltIn = (policy) => TAX_POLICIES.some((p) => p.id === policy.id);

const bracketsText = (brackets) => brackets.map(([limit, rate], i) => (limit == null ? `di atasnya ${decimal(rate)}%` : `${i ? '' : 'sampai '}${limit >= 1e9 ? `${decimal(limit / 1e9)} miliar` : `${decimal(limit / 1e6)} juta`} ${decimal(rate)}%`)).join(', ');

/** Kedua kebijakan berdampingan, dengan contoh untuk satu penghasilan */
function comparison(rules, { gross = 8000000, status = 'TK/0' } = {}) {
  const active = taxPolicy(rules);
  const shown = isBuiltIn(active) ? TAX_POLICIES : [...TAX_POLICIES, active];
  const results = shown.map((p) => {
    const t = monthlyTax(gross, status, p);
    return { ...t, free: p.dtp > 0 && gross <= p.dtp };
  });
  const line = (label, get) => html`<tr><th scope="row">${label}</th>${shown.map((p, i) => html`<td>${get(p, results[i])}</td>`)}</tr>`;
  return html`<div class="table-wrap"><table class="table table-top compare"><thead><tr><th><span class="sr-only">Hal</span></th>${shown.map((p) => html`<th>${AGE[p.age] ?? 'Buatan Sendiri'}${p === active && html` ${icon('check', 'icon-sm')}`}</th>`)}</tr></thead><tbody>
    ${line('Nama', (p) => html`<b>${p.name}</b>`)}
    ${line('Keadaan', (p) => p.status ?? 'Diatur sendiri')}
    ${line('Cara', (p) => p.note ?? 'Tarif efektif bulanan, lalu hitungan setahun di bulan terakhir.')}
    ${line('Penghasilan Tidak Kena Pajak', (p) => `${rupiah(p.ptkp.self)} setahun, kawin ${rupiah(p.ptkp.married)}, tiap tanggungan ${rupiah(p.ptkp.dependent)}`)}
    ${line('Tarif Setahun', (p) => bracketsText(p.brackets))}
    ${line('Ditanggung Pemerintah', (p) => (p.dtp > 0 ? `Bruto sampai ${rupiah(p.dtp)} sebulan` : 'Tidak ada'))}
    ${line('Dasar Hukum', (p) => p.law ?? 'Ditentukan perusahaan')}
    ${line(`Contoh ${rupiah(gross)}, ${status}`, (p, r) => html`Pajak ${decimal(r.rate)}% = ${rupiah(r.tax)}. <b>${r.free ? 'Dibayar pemerintah, gaji tidak berkurang' : `Dipotong ${rupiah(r.tax)}`}.</b>`)}</tbody></table></div>`;
}

const TER_TITLE = { A: 'Tarif Bulanan A (TK/0, TK/1, K/0)', B: 'Tarif Bulanan B (TK/2, TK/3, K/1, K/2)', C: 'Tarif Bulanan C (K/3)' };
const terText = (table) => table.map(([limit, rate]) => `${limit == null ? 'seterusnya' : number(limit)}\t${decimal(rate)}`).join('\n');

/** Baris "5.400.000 <tab> 0" dari Excel menjadi [[5400000, 0], ...]. Mengembalikan null bila ada yang tidak terbaca. */
function parseTable(text) {
  const rows = text.trim().split('\n').map((line) => line.trim().match(/^(.*?)[\t; ]+([\d.,]+)\s*%?$/));
  if (rows.some((m) => !m) || !rows.length) return null;
  const table = rows.map(([, limit, rate], i) => [i === rows.length - 1 ? null : parseMoney(limit), Number(rate.replace(',', '.'))]);
  return table.every(([limit, rate], i) => rate >= 0 && rate <= 100 && (limit == null || limit > (table[i - 1]?.[0] ?? 0))) ? table : null;
}

const UNREADABLE = 'Belum terbaca. Tulis batas atas lalu tarif, makin ke bawah makin besar.';
/** Pemeriksaan tabel tarif sebelum pindah bagian atau menyimpan */
export const taxChecks = Object.fromEntries(['brackets', 'ter.A', 'ter.B', 'ter.C'].map((key) => [`pajak.${key}`, (d) => (parseTable(d[`pajak.${key}`]) ? '' : UNREADABLE)]));

const editor = (p) => html`${section('Kebijakan Buatan Sendiri', 'Salinan dari kebijakan yang dipilih tadi. Ubah bagian yang berbeda di peraturan barunya.', html`<div class="grid">
    ${field({ name: 'pajak.name', label: 'Nama Kebijakan', value: p.name, required: true, maxlength: 60, change: 'kebijakanSendiri' })}
    ${money({ name: 'pajak.ptkp.self', label: 'PTKP Diri Sendiri', value: p.ptkp.self, suffix: 'setahun', span: 6, input: 'kebijakanSendiri' })}
    ${money({ name: 'pajak.ptkp.married', label: 'Tambahan Kawin', value: p.ptkp.married, span: 6, input: 'kebijakanSendiri' })}
    ${money({ name: 'pajak.ptkp.dependent', label: 'Tambahan Tiap Tanggungan', value: p.ptkp.dependent, span: 6, input: 'kebijakanSendiri' })}
    ${money({ name: 'pajak.dtp', label: 'Ditanggung Pemerintah Sampai Bruto', value: p.dtp, suffix: 'sebulan', span: 6, input: 'kebijakanSendiri', help: 'Isi 0 bila pajaknya dipotong dari gaji seperti biasa.' })}
    ${field({ name: 'pajak.occupational.rate', type: 'number', label: 'Biaya Jabatan', value: p.occupational.rate, min: 0, max: 100, step: 'any', suffix: '%', span: 6, input: 'kebijakanSendiri' })}
    ${money({ name: 'pajak.occupational.cap', label: 'Biaya Jabatan Paling Banyak', value: p.occupational.cap, suffix: 'sebulan', span: 6, input: 'kebijakanSendiri' })}</div>`)}
  ${section('Tabel Tarif', 'Satu baris satu jenjang: batas atas, lalu tarif persen. Bisa ditempel langsung dari dua kolom Excel. Baris terakhir berlaku seterusnya.', html`<div class="grid">
    ${textarea({ name: 'pajak.brackets', label: 'Tarif Setahun', value: terText(p.brackets), rows: 6, maxlength: 2000, span: 6, input: 'tabelPajak' })}
    ${Object.entries(TER_TITLE).map(([key, label]) => textarea({ name: `pajak.ter.${key}`, label, value: terText(p.ter[key]), rows: 6, maxlength: 4000, span: 6, input: 'tabelPajak' }))}</div>
    <p style="margin-top:1.8rem"><button type="button" class="btn btn-danger btn-sm" data-do="hapusKebijakan">${icon('trash')}Hapus Kebijakan Ini</button></p>`)}`;

export function tax(rules, { example }) {
  const active = taxPolicy(rules);
  return html`<div class="form-cols"><div>${section('Cara Kerja', '', html`<div class="grid">
      ${choiceRule(rules, 'tax.method', 'Hitungan PPh 21', [['auto', 'Otomatis'], ['manual', 'Diisi HR Di Slip']])}
      ${choiceRule(rules, 'tax.bearer', 'Pajak Ditanggung', [['employee', 'Karyawan, Dipotong Dari Gaji'], ['company', 'Perusahaan, Lewat Tunjangan Pajak']], { help: 'Bila ditanggung perusahaan, slip berisi Tax Allowance sebesar pajaknya, jadi gaji bersih tidak berkurang.' })}</div>`)}</div>
    <div>${section('Kebijakan Pajak', 'Dipakai untuk gaji mulai bulan berlakunya aturan ini.', html`<div class="grid">
      ${select({ name: 'tax.policy', label: 'Yang Dipakai', value: active.id, options: taxPolicies(rules).map((p) => [p.id, nameOf(p)]), change: 'kebijakan' })}</div>
      ${active.pending && html`<div style="margin-top:1.4rem">${notice('Peraturan menterinya belum terbit saat aplikasi ini diperbarui (2 Januari 2027), jadi syaratnya masih bisa berubah. Pakai kebijakan lama dulu, lalu buat aturan baru setelah PMK-nya keluar.', { tone: 'warn', name: 'warn' })}</div>`}
      <p style="margin-top:1.4rem"><button type="button" class="btn btn-quiet btn-sm" data-do="salinKebijakan">${icon('copy')}Salin Dan Ubah Sendiri</button></p>`)}</div></div>
    ${!isBuiltIn(active) && html`<div class="form-cols">${editor(active)}</div>`}
    <section class="section"><div class="section-head"><div><h2>Perbandingan</h2></div></div>
      <div class="filters" style="align-items:flex-end">${money({ name: 'contoh.gross', label: 'Contoh Bruto Sebulan', value: example?.gross ?? 8000000 })}${select({ name: 'contoh.status', label: 'Status PTKP', value: example?.status ?? 'TK/0', options: PTKP })}<button type="button" class="btn btn-quiet" data-do="contoh">Hitung Contoh</button></div>
      ${comparison(rules, example)}</section>`;
}

const setValue = (policy, path, value) => {
  const keys = path.split('.').slice(1);
  const last = keys.pop();
  keys.reduce((target, key) => target[key], policy)[last] = value;
};

export const taxActions = {
  kebijakan(el, ctx) {
    ctx.data.draft.tax.policy = el.value;
    ctx.changed();
    ctx.draw();
  },
  contoh(el, ctx) {
    const form = el.closest('form').elements;
    ctx.data.example = { gross: parseMoney(form['contoh.gross'].value), status: form['contoh.status'].value };
    ctx.draw();
  },
  salinKebijakan(el, ctx) {
    const { draft } = ctx.data;
    const { age, status, pending, law, note, ...base } = structuredClone(taxPolicy(draft));
    const copy = { ...base, id: `p${Date.now().toString(36)}`, name: `Salinan ${base.name}`.slice(0, 60) };
    draft.tax.custom.push(copy);
    draft.tax.policy = copy.id;
    ctx.changed();
    ctx.draw();
    toast('Kebijakan disalin. Ubah angkanya, lalu simpan.');
  },
  kebijakanSendiri(el, ctx) {
    const value = 'money' in el.dataset ? parseMoney(el.value) : el.type === 'number' ? Number(el.value) : el.value.trim();
    setValue(taxPolicy(ctx.data.draft), el.name, value);
    ctx.changed();
  },
  tabelPajak(el, ctx) {
    const table = parseTable(el.value);
    el.closest('.field').querySelector('.error').textContent = table ? '' : UNREADABLE;
    if (!table) return;
    setValue(taxPolicy(ctx.data.draft), el.name, table);
    ctx.changed();
  },
  async hapusKebijakan(el, ctx) {
    const { draft } = ctx.data;
    const policy = taxPolicy(draft);
    if (!await confirmDialog({ title: `Hapus ${policy.name}?`, yes: 'Hapus', danger: true })) return;
    draft.tax.custom = draft.tax.custom.filter((p) => p.id !== policy.id);
    draft.tax.policy = TAX_POLICIES[0].id;
    ctx.changed();
    ctx.draw();
  },
};
