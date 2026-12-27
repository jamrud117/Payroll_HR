import { html } from '../../core/dom.js';
import { AppError } from '../../core/api.js';
import { forgetEmployees, listDepartments, listEmployees } from '../../services/employees.js';
import { addDepartment, deleteDepartment, renameDepartment } from '../../services/settings.js';
import { confirmDialog, openDialog } from '../../ui/dialog.js';
import { field, section, validate } from '../../ui/form.js';
import { icon } from '../../ui/icon.js';
import { empty } from '../../ui/parts.js';
import { toast } from '../../ui/toast.js';
import { settingsPage } from './layout.js';

export default settingsPage('departemen', {
  async load() {
    const [departments, employees] = await Promise.all([listDepartments(), listEmployees()]);
    return { rows: departments.map((d) => {
      const members = employees.filter((e) => e.department === d.name);
      return { ...d, count: members.length, managers: members.filter((e) => e.role === 'manager').map((e) => e.full_name) };
    }) };
  },

  view: ({ rows }) => html`<div class="columns is-roomy">
    <section class="section"><div class="section-head"><h2>Departemen</h2><span class="muted">${rows.length} departemen</span></div>
    ${rows.length ? html`<div class="list">${rows.map((d) => html`<div class="row"><span class="row-main"><b>${d.name}</b><small>${d.managers.length ? `Atasan: ${d.managers.join(', ')}` : 'Belum ada atasan, pengajuan diputuskan HR'}</small></span><span class="nowrap muted">${d.count} orang</span>
      <button type="button" class="icon-btn" data-do="ubah" data-id="${d.id}" data-name="${d.name}" aria-label="Ganti Nama ${d.name}">${icon('edit')}</button><button type="button" class="icon-btn" data-do="hapus" data-id="${d.id}" data-name="${d.name}" data-count="${d.count}" aria-label="Hapus ${d.name}">${icon('trash')}</button></div>`)}</div>`
    : empty('Belum Ada Departemen', 'Tambahkan di sini, atau ketik langsung saat mengisi data karyawan.', { name: 'building' })}</section>
    <form data-do="tambah" novalidate>${section('Tambah Departemen', 'Karyawan berperan Atasan melihat kehadiran dan menyetujui pengajuan karyawan di departemennya.', html`
      ${field({ name: 'name', label: 'Nama Departemen', required: true, maxlength: 60 })}<p style="margin-top:1.8rem"><button class="btn btn-quiet">${icon('plus')}Tambah</button></p>`)}</form></div>`,

  actions: {
    async tambah(form, ctx) {
      const d = validate(form);
      if (!d) return;
      await addDepartment(d.name);
      toast(`Departemen ${d.name} ditambahkan.`);
      await ctx.reload();
    },
    async ubah({ dataset }, ctx) {
      const result = await openDialog(html`<div class="dialog-body"><h2>Ganti Nama Departemen</h2>${field({ name: 'name', label: 'Nama', value: dataset.name, required: true, maxlength: 60 })}</div>
        <div class="dialog-foot"><button type="button" class="btn btn-quiet" data-close>Batal</button><button class="btn" value="ya">Simpan</button></div>`);
      const name = result?.value === 'ya' && result.data.name.trim();
      if (!name || name === dataset.name) return;
      await renameDepartment(dataset.id, name);
      forgetEmployees();
      toast('Nama departemen diganti.');
      await ctx.reload();
    },
    async hapus({ dataset }, ctx) {
      if (+dataset.count > 0) throw new AppError(`Masih ada ${dataset.count} karyawan di ${dataset.name}. Pindahkan dulu ke departemen lain.`);
      if (!await confirmDialog({ title: `Hapus ${dataset.name}?`, yes: 'Hapus', danger: true })) return;
      await deleteDepartment(dataset.id);
      toast('Departemen dihapus.');
      await ctx.reload();
    },
  },
});
