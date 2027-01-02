import { html } from '../core/dom.js';
import { AppError } from '../core/api.js';
import { dateShort, rupiah } from '../core/format.js';
import { PTKP } from '../domain/status.js';
import { downloadTemplate, employeeColumns } from '../services/exports.js';
import { importEmployees, listEmployees } from '../services/employees.js';
import { fromSerial, readCsv, readXlsx } from '../services/xlsx.js';
import { icon } from '../ui/icon.js';
import { board, notice, pageHead, pairs, panel, pill } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const clean = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function toDate(value) {
  if (typeof value === 'number') return fromSerial(value);
  const text = String(value).trim();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return check(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  return m ? check(+m[3], +m[2], +m[1]) : null;
}
function check(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}

/** Ubah baris mentah Excel menjadi data karyawan beserta daftar masalahnya */
function interpret(raw, known, all) {
  const headAt = raw.findIndex((row) => row.some((c) => clean(c) === 'idkaryawan'));
  if (headAt < 0) throw new AppError('Kolom "ID Karyawan" tidak ditemukan. Pakai templat yang disediakan.');
  const index = new Map(raw[headAt].map((h, i) => [clean(h), i]));
  const columns = all.map((c) => ({ ...c, at: index.get(clean(c.header)) })).filter((c) => c.at != null);
  const seen = new Map();
  const emails = new Map();
  const rows = [];
  raw.slice(headAt + 1).forEach((cells, i) => {
    if (!cells.some((c) => c != null && String(c).trim() !== '')) return;
    const row = { row: headAt + i + 2, details: {}, salary: {} };
    const groups = { details: row.details, salary: row.salary, extra: {} };
    const errors = [];
    for (const c of columns) {
      const value = cells[c.at];
      if (value == null || String(value).trim() === '') {
        if (c.required) errors.push(`${c.header} kosong`);
        continue;
      }
      const target = groups[c.group] ?? row;
      if (c.type === 'date') {
        target[c.key] = toDate(value);
        if (!target[c.key]) errors.push(`${c.header} "${value}" bukan tanggal`);
      } else if (c.type === 'money' || c.type === 'number') {
        const n = typeof value === 'number' ? value : Number(String(value).replace(/[^\d-]/g, ''));
        if (!(n >= 0)) errors.push(`${c.header} harus angka`);
        target[c.key] = Math.round(n);
      } else if (c.options) {
        const found = Object.entries(c.options).find(([k, label]) => [clean(k), clean(label)].includes(clean(value)));
        if (found) [target[c.key]] = found;
        else errors.push(`${c.header} "${value}" tidak dikenal`);
      } else target[c.key] = String(value).trim();
    }
    if (Object.keys(groups.extra).length) row.salary.extra = groups.extra;
    if (row.details.ptkp_status) {
      row.details.ptkp_status = row.details.ptkp_status.toUpperCase().replace(/\s/g, '').replace(/^(TK|K)(\d)$/, '$1/$2');
      if (!PTKP.includes(row.details.ptkp_status)) errors.push('Status PTKP tidak dikenal');
    }
    if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) errors.push('Format email salah');
    const id = clean(row.employee_no);
    if (id && seen.has(id)) errors.push(`ID sama dengan baris ${seen.get(id)}`);
    seen.set(id, row.row);
    const mail = row.email?.toLowerCase();
    if (mail && emails.has(mail)) errors.push(`Email sama dengan baris ${emails.get(mail)}`);
    if (mail) emails.set(mail, row.row);
    rows.push({ data: row, errors, exists: known.has(String(row.employee_no ?? '').toLowerCase()) });
  });
  if (!rows.length) throw new AppError('Tidak ada baris data di bawah judul kolom.');
  const used = new Set(columns.map((c) => clean(c.header)));
  return { rows, ignored: raw[headAt].filter((h) => clean(h) && !used.has(clean(h))).map(String) };
}

const RULES = { date: 'Tanggal, misalnya 01/06/2024', money: 'Rupiah', number: 'Angka' };
const ruleOf = (c) => (c.required ? 'Wajib' : c.options ? Object.values(c.options).join(', ') : c.key === 'ptkp_status' ? `${PTKP[0]} sampai ${PTKP.at(-1)}` : c.per ? `Rupiah ${c.per}` : RULES[c.type] ?? 'Teks');

export default {
  async load() {
    const [employees, columns] = await Promise.all([listEmployees({ activeOnly: false }), employeeColumns()]);
    return { columns, known: new Set(employees.map((e) => e.employee_no.toLowerCase())) };
  },

  view: (data, ctx, parts) => board(html`
    ${pageHead('Impor Karyawan', { back: ['#/karyawan', 'Karyawan'], note: 'Isi templat Excel, unggah, periksa, lalu simpan. Semua baris tersimpan sekaligus atau tidak sama sekali.', actions: html`<button class="btn btn-quiet" data-do="templat">${icon('download')}Unduh Templat</button>` })}
    <label class="upload is-big">${icon('upload')}<span><b>Pilih File Excel Atau CSV, Atau Seret Ke Sini</b><small class="muted">Berkas .xlsx dari templat, atau hasil Unduh Data Karyawan.</small></span><input type="file" accept=".xlsx,.csv" data-change="baca"></label>
    <div style="margin-top:2.2rem">${parts.preview}</div>`, html`
    ${panel('Caranya', html`<ol class="tips is-steps"><li>Tekan <b>Unduh Templat</b>, lalu isi satu baris untuk satu karyawan.</li><li>Unggah filenya di sini. Baris yang salah ditandai sebelum disimpan.</li><li>Tekan <b>Simpan</b>, lalu buat kode aktivasi dari menu Karyawan.</li></ol>`)}
    ${panel('Yang Wajib Diisi', html`<p>${data.columns.filter((c) => c.required).map((c) => c.header).join(', ')}. Kolom lain boleh menyusul.</p><p>ID yang sudah ada diperbarui, dan kolom yang dikosongkan tetap memakai data lama. ${data.known.size} ID sudah terdaftar.</p>`)}`, 'late'),

  parts: {
    preview({ rows, filename, columns, ignored }) {
      if (!rows) return html`<div class="section-head"><h2>Kolom Di Templat</h2></div>${pairs(columns.map((c) => [c.header, ruleOf(c)]))}`;
      const bad = rows.filter((r) => r.errors.length);
      return html`
        ${bad.length ? notice(html`<b>${bad.length} dari ${rows.length} baris perlu diperbaiki.</b> Betulkan di Excel, lalu unggah lagi.`, { tone: 'bad', name: 'alert' })
          : notice(html`<b>${rows.length} baris siap disimpan</b> dari ${filename}: ${rows.filter((r) => !r.exists).length} karyawan baru, ${rows.filter((r) => r.exists).length} diperbarui.`, { tone: 'good', name: 'check-circle' })}
        ${ignored.length > 0 && html`<div style="margin-top:1rem">${notice(`Kolom ini tidak ada di templat, jadi dilewati: ${ignored.join(', ')}.`, { tone: 'warn', name: 'warn' })}</div>`}
        <div class="table-wrap" style="margin-top:1.6rem"><table class="table table-tight"><thead><tr><th class="num">Baris</th><th>ID</th><th>Nama</th><th>Unit</th><th>Email</th><th>Masuk</th><th class="num">Gaji Pokok</th><th>Hasil</th></tr></thead>
          <tbody>${[...bad, ...rows.filter((r) => !r.errors.length)].slice(0, 200).map(({ data: d, errors, exists }) => html`<tr><td class="num">${d.row}</td><td class="nowrap">${d.employee_no}</td><td>${d.full_name}</td><td>${[d.division, d.department, d.section].filter(Boolean).join(', ')}</td><td>${d.email}</td><td class="nowrap">${dateShort(d.join_date)}</td><td class="num">${d.salary.basic_salary != null && rupiah(d.salary.basic_salary)}</td><td>${errors.length ? html`<span class="error">${errors.join('; ')}</span>` : exists ? pill('Diperbarui', 'izin') : pill('Baru', 'hadir')}</td></tr>`)}</tbody></table></div>
        ${!bad.length && html`<div class="form-foot"><button class="btn" data-do="simpan">Simpan ${rows.length} Karyawan</button></div>`}`;
    },
  },

  actions: {
    templat: () => downloadTemplate(),
    async baca(input, ctx) {
      const [file] = input.files;
      input.value = '';
      if (!file) return;
      const raw = /\.csv$/i.test(file.name) ? await readCsv(file) : await readXlsx(file);
      Object.assign(ctx.data, interpret(raw, ctx.data.known, ctx.data.columns));
      ctx.data.filename = file.name;
      ctx.part('preview');
    },
    async simpan(el, ctx) {
      const n = await importEmployees(ctx.data.rows.map((r) => r.data));
      toast(`${n} karyawan disimpan.`);
      ctx.go('/karyawan');
    },
  },
};
