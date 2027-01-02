// Struktur organisasi: divisi, departemen, dan seksi, beserta siapa yang ada di dalamnya

import { html } from '../../core/dom.js';
import { AppError } from '../../core/api.js';
import { app, inUnit } from '../../core/store.js';
import { signed } from '../../domain/identity.js';
import { LEVELS } from '../../domain/units.js';
import { listEmployees, listUnits, placeEmployees } from '../../services/employees.js';
import { deleteUnit, saveUnit } from '../../services/settings.js';
import { confirmDialog, formDialog } from '../../ui/dialog.js';
import { checkedValues, field, select } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty } from '../../ui/parts.js';
import { employeePicker } from '../../ui/picker.js';
import { openPop } from '../../ui/popover.js';
import { toast, toastError } from '../../ui/toast.js';
import { addUnit } from '../../ui/unit.js';
import { settingsPage } from './layout.js';

export default settingsPage('struktur', {
  tables: [],

  async load() {
    const [rows, employees] = await Promise.all([listUnits(), listEmployees()]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return {
      employees,
      loose: employees.filter((e) => !app.units.has(e.unit_id)),
      units: [...app.units.values()].map((u) => ({
        ...byId.get(u.id), ...u,
        count: employees.filter((e) => inUnit(e, u.id)).length,
        managers: employees.filter((e) => e.unit_id === u.id && e.role === 'manager').map((e) => e.full_name),
      })),
    };
  },

  view: ({ units, loose }) => html`<div class="columns is-roomy">
    <section class="section"><div class="section-head"><div><h2>Struktur Organisasi</h2><p>Divisi berisi departemen, departemen berisi seksi.</p></div>
        <button type="button" class="btn btn-quiet btn-sm" data-do="tambah" data-level="1">${icon('plus')}Tambah Divisi</button></div>
      ${units.length ? html`<ul class="tree">${units.map(row)}</ul>` : empty('Belum Ada Struktur', 'Mulai dari divisi, misalnya Production, lalu isi departemen dan seksinya.', { name: 'building' })}
      <p style="margin-top:1.6rem"><button type="button" class="link" data-do="tambah" data-level="2">Tambah Departemen Tanpa Divisi</button></p></section>
    <div>${loose.length > 0 && html`<section class="section"><div class="section-head"><div><h2>Belum Ditempatkan</h2><p>${loose.length} karyawan belum punya unit.</p></div></div>
        <p class="names">${loose.slice(0, 12).map((e) => html`<a href="#/karyawan/${e.id}/ubah">${e.full_name}</a>`)}${loose.length > 12 && html`<span>dan ${loose.length - 12} lainnya</span>`}</p></section>`}
      <section class="section"><div class="section-head"><h2>Dipakai Untuk Apa</h2></div>
        <ul class="tips"><li>Atasan melihat kehadiran dan menyetujui pengajuan di unitnya beserta semua unit di dalamnya.</li>
          <li>Libur bisa diatur per unit. Yang berlaku untuk divisi ikut berlaku di departemen dan seksinya.</li>
          <li>Template persetujuan bisa dibuat khusus untuk unit tertentu.</li>
          <li>Daftar karyawan, kehadiran, lembur, dan laporan bisa disaring per unit.</li></ul></section></div></div>`,

  actions: {
    async tambah({ dataset }, ctx) {
      const level = +dataset.level;
      if (!await addUnit(level, dataset.parent || null)) return;
      toast(`${LEVELS[level]} ditambahkan.`);
      await ctx.reload();
    },
    lain(el, ctx) {
      const unit = ctx.data.units.find((u) => u.id === el.dataset.id);
      const by = unit.changed_by ?? unit.made_by;
      const box = openPop(el, html`${by && html`<div class="pop-head"><small class="muted">${unit.changed_by ? 'Diubah' : 'Dibuat'} ${signed(by)}</small></div><hr>`}
        <button type="button" data-act="place">${icon('userPlus')}Tempatkan Karyawan</button><a href="#/pengaturan/libur/baru?unit=${unit.id}">${icon('calendar')}Atur Libur</a>
        <button type="button" data-act="edit">${icon('edit')}Ubah Nama Atau Letak</button><hr><button type="button" class="danger" data-act="remove">${icon('trash')}Hapus</button>`);
      box?.addEventListener('click', (event) => {
        const act = event.target.closest('[data-act]')?.dataset.act;
        if (act) ({ place, edit, remove })[act](unit, ctx).catch(toastError);
      });
    },
  },
});

const row = (u) => html`<li class="${!u.depth && 'is-top'}" style="--depth:${u.depth}"><span class="row-main"><b>${u.name}</b><small>${LEVELS[u.level]}${u.managers.length > 0 && `, atasan ${u.managers.join(' dan ')}`}</small></span>
  <span class="nowrap muted">${u.count} orang</span>
  ${u.level < 3 && html`<button type="button" class="icon-btn" data-do="tambah" data-level="${u.level + 1}" data-parent="${u.id}" aria-label="Tambah ${LEVELS[u.level + 1]} Di ${u.name}" title="Tambah ${LEVELS[u.level + 1]}">${icon('plus')}</button>`}
  <button type="button" class="icon-btn" data-do="lain" data-id="${u.id}" aria-label="Tindakan Untuk ${u.name}" aria-expanded="false">${icon('more')}</button></li>`;

async function place(unit, ctx) {
  const others = ctx.data.employees.filter((e) => e.unit_id !== unit.id);
  const result = await formDialog({
    title: `Tempatkan Di ${unit.name}`, body: `Karyawan yang dipilih pindah ke ${LEVELS[unit.level].toLowerCase()} ini. Libur yang sudah lewat tidak berubah, yang akan datang mengikuti unit barunya.`, yes: 'Tempatkan',
    fields: employeePicker({ name: 'orang', employees: others, note: (e) => [e.employee_no, e.department || 'belum ditempatkan'].join(', ') }),
  });
  if (!result) return;
  const ids = checkedValues(result.form, 'orang');
  await placeEmployees(unit.id, ids);
  toast(`${ids.length} karyawan ditempatkan di ${unit.name}.`);
  await ctx.reload();
}

async function edit(unit, ctx) {
  // Letak = tingkat dan induknya sekaligus. Unit ini dan isinya tidak bisa menjadi induknya sendiri.
  const spots = [['1:', 'Divisi'], ['2:', 'Departemen Tanpa Divisi'], ...ctx.data.units.filter((u) => u.level < 3 && !u.ids.includes(unit.id)).map((u) => [`${u.level + 1}:${u.id}`, `${LEVELS[u.level + 1]} Di ${u.names.join(', ')}`])];
  const result = await formDialog({
    title: `Ubah ${unit.name}`,
    fields: html`<div class="stack">${field({ name: 'name', label: 'Nama', value: unit.name, required: true, maxlength: 60 })}
      ${select({ name: 'spot', label: 'Letak', value: `${unit.level}:${unit.parent_id ?? ''}`, options: spots })}</div>`,
  });
  if (!result) return;
  const [level, parent] = result.data.spot.split(':');
  await saveUnit({ id: unit.id, name: result.data.name, level: +level, parent_id: parent || null });
  toast('Struktur organisasi disimpan.');
  await ctx.reload();
}

async function remove(unit, ctx) {
  if (unit.count) throw new AppError(`Masih ada ${unit.count} karyawan di ${unit.name}. Pindahkan dulu ke unit lain.`);
  if (!await confirmDialog({ title: `Hapus ${unit.name}?`, yes: 'Hapus', danger: true })) return;
  await deleteUnit(unit.id);
  toast(`${unit.name} dihapus.`);
  await ctx.reload();
}
