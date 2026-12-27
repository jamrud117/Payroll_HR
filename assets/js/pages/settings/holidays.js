import { html } from '../../core/dom.js';
import { today } from '../../core/clock.js';
import { dateFull, dayMonth } from '../../core/format.js';
import { HOLIDAY_KIND } from '../../domain/status.js';
import { deleteHoliday, listHolidays, saveHoliday } from '../../services/settings.js';
import { confirmDialog } from '../../ui/dialog.js';
import { field, select, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty, notice, pill } from '../../ui/parts.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

const TONE = { nasional: 'alfa', cuti_bersama: 'cuti', perusahaan: 'izin' };

export default settingsPage('libur', {
  async load({ query }) {
    const year = Number(query.tahun) || +today().slice(0, 4);
    return { year, rows: await listHolidays(year) };
  },

  view: ({ year, rows }) => html`
    <div class="section-head"><h2>Hari Libur</h2><div class="stepper"><button type="button" class="icon-btn" data-do="tahun" data-value="${year - 1}" aria-label="Tahun Sebelumnya">${icon('left')}</button><b style="padding:0 8px">${year}</b><button type="button" class="icon-btn" data-do="tahun" data-value="${year + 1}" aria-label="Tahun Berikutnya">${icon('right')}</button></div></div>
    <p class="muted" style="margin-bottom:18px">Tanggal di daftar ini tidak dihitung sebagai hari kerja, dan lembur pada hari itu memakai tarif hari libur. Hapus cuti bersama yang tidak diliburkan perusahaan.</p>
    <form data-do="tambah" novalidate><div class="grid" style="align-items:start">
      ${field({ name: 'date', type: 'date', label: 'Tanggal', required: true, min: `${year}-01-01`, max: `${year}-12-31`, span: 3 })}
      ${field({ name: 'name', label: 'Nama Libur', required: true, maxlength: 80, span: 6 })}
      ${select({ name: 'kind', label: 'Jenis', value: 'perusahaan', options: Object.entries(HOLIDAY_KIND), span: 3 })}</div>
      <p style="margin:14px 0 24px"><button class="btn btn-quiet">${icon('plus')}Tambah Libur</button></p></form>
    ${rows.length ? html`<div class="list">${rows.map((h) => html`<div class="row"><span class="row-main"><b>${h.name}</b><small>${dateFull(h.holiday_date)}</small></span>${pill(HOLIDAY_KIND[h.kind], TONE[h.kind])}<button type="button" class="icon-btn" data-do="hapus" data-date="${h.holiday_date}" data-name="${h.name}" aria-label="Hapus ${h.name}">${icon('trash')}</button></div>`)}</div>`
    : html`${empty(`Libur ${year} Belum Diisi`, 'Isi setelah SKB 3 Menteri tentang hari libur nasional dan cuti bersama tahun itu terbit.', { name: 'calendar' })}`}
    ${rows.length > 0 && html`<div style="margin-top:16px">${notice('Menambah atau menghapus libur langsung memperbarui hitungan telat dan hari kerja pada tanggal itu. Periode gaji yang masih draf akan meminta dihitung ulang.')}</div>`}`,

  actions: {
    tahun: (el, ctx) => ctx.setQuery({ tahun: el.dataset.value }),
    async tambah(form, ctx) {
      const d = validate(form);
      if (!d) return;
      await saveHoliday({ holiday_date: d.date, name: d.name, kind: d.kind });
      toast(`${d.name} ditambahkan.`);
      await ctx.reload();
    },
    async hapus({ dataset }, ctx) {
      if (!await confirmDialog({ title: `Hapus ${dataset.name}?`, body: `${dayMonth(dataset.date)} kembali menjadi hari kerja biasa bila jatuh di hari kerja.`, yes: 'Hapus Libur', danger: true })) return;
      await deleteHoliday(dataset.date);
      toast('Libur dihapus.');
      await ctx.reload();
    },
  },
});
