import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateShort, rupiah } from '../core/format.js';
import { EMPLOYMENT, ROLE } from '../domain/status.js';
import { issueCodes, leaveBalances, listFullEmployees } from '../services/employees.js';
import { exportEmployees } from '../services/exports.js';
import { downloadXlsx } from '../services/xlsx.js';
import { confirmDialog } from '../ui/dialog.js';
import { optionList, searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { balanceText } from '../ui/leave-balance.js';
import { openPop } from '../ui/popover.js';
import { empty, pageHead, paginate, person, pill } from '../ui/parts.js';
import { toast, toastError } from '../ui/toast.js';
import { tenure } from './profile.js';

const ACCOUNT = {
  aktif: ['Akun Aktif', (e) => e.user_id],
  belum: ['Belum Aktivasi', (e) => !e.user_id && e.email],
  tanpa: ['Tanpa Email', (e) => !e.email],
};

const accountPill = (e) => (e.user_id ? pill('Aktif', 'hadir') : e.email ? pill('Belum Aktivasi', 'tunggu') : pill('Tanpa Email'));

export default {
  async load({ query, state }) {
    if (query.akun) state.account = query.akun;
    const [employees, balances] = await Promise.all([listFullEmployees(), leaveBalances(+today().slice(0, 4))]);
    const byId = new Map(balances.map((b) => [b.employee_id, b]));
    return { employees: employees.map((e) => ({ ...e, balance: byId.get(e.id) })), departments: [...new Set(employees.map((e) => e.department).filter(Boolean))].sort() };
  },

  view: ({ employees, departments }, { state }, parts) => html`
    ${pageHead('Karyawan', { note: `${employees.filter((e) => e.status === 'active').length} karyawan aktif.`, actions: html`
      <button class="btn btn-quiet" data-do="lain" aria-expanded="false">${icon('more')}Lainnya</button><a class="btn" href="#/karyawan/baru">${icon('plus')}Tambah Karyawan</a>` })}
    <div class="filters">${searchBox({ value: state.q, placeholder: 'Cari Nama, ID, Atau Jabatan', input: 'cari' })}
      <select class="input input-sm" aria-label="Departemen" data-change="departemen">${optionList([['', 'Semua Departemen'], ...departments], state.dept)}</select>
      <select class="input input-sm" aria-label="Akun" data-change="akun">${optionList([['', 'Semua Akun'], ...Object.entries(ACCOUNT).map(([k, [label]]) => [k, label])], state.account)}</select>
      <select class="input input-sm" aria-label="Status" data-change="status">${optionList([['active', 'Aktif'], ['inactive', 'Nonaktif'], ['', 'Semua Status']], state.status ?? 'active')}</select></div>
    ${parts.list}`,

  parts: {
    list({ employees }, { state }) {
      const words = (state.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const status = state.status ?? 'active';
      const found = employees.filter((e) => (!status || e.status === status) && (!state.dept || e.department === state.dept)
        && (!state.account || ACCOUNT[state.account][1](e)) && words.every((w) => `${e.full_name} ${e.employee_no} ${e.position}`.toLowerCase().includes(w)));
      const { rows, bar } = paginate(found, state.page, 30);
      if (!rows.length) return empty('Tidak Ada Yang Cocok', 'Ubah penyaring atau kata pencarian.', { name: 'search' });
      return html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Karyawan</th><th>Departemen</th><th class="medium-only">Masuk</th><th class="roomy-only">Masa Kerja</th><th>Status Kerja</th><th class="roomy-only">Akhir Kontrak</th><th class="roomy-only">Nomor HP</th><th class="num">Sisa Cuti</th><th class="num">Gaji Pokok</th><th>Akun</th></tr></thead>
        <tbody>${rows.map((e) => html`<tr data-href="#/karyawan/${e.id}"><td>${person(e, { href: `#/karyawan/${e.id}` })}</td><td class="wide">${e.department || '-'}<small>${e.position}</small></td>
          <td class="nowrap medium-only">${dateShort(e.join_date)}</td><td class="nowrap roomy-only">${tenure(e.join_date, e.resign_date ?? today())}</td><td class="desktop-only">${e.status === 'active' ? EMPLOYMENT[e.employment_type] : pill('Nonaktif')}${e.role !== 'employee' && html`<small>${ROLE[e.role]}</small>`}</td>
          <td class="nowrap roomy-only">${dateShort(e.contract_end_date)}</td><td class="nowrap roomy-only">${e.phone || '-'}</td><td class="num desktop-only">${e.balance ? balanceText(e.balance) : '-'}</td><td class="num desktop-only">${rupiah(e.salary.basic_salary)}</td><td class="up">${e.status === 'active' ? accountPill(e) : html`<span class="phone-only">${pill('Nonaktif')}</span>`}</td></tr>`)}</tbody></table></div>${bar}
        ${employees.length === 1 && empty('Baru Ada Anda Di Sini', 'Tambahkan karyawan satu per satu, atau impor sekaligus dari Excel.', { name: 'people', action: html`<a class="btn" href="#/karyawan/impor">${icon('upload')}Impor Dari Excel</a>` })}`;
    },
  },

  actions: {
    cari: (el, ctx) => filter(ctx, { q: el.value }),
    departemen: (el, ctx) => filter(ctx, { dept: el.value }),
    akun: (el, ctx) => filter(ctx, { account: el.value }),
    status: (el, ctx) => filter(ctx, { status: el.value }),
    halaman: (el, ctx) => filter(ctx, { page: +el.dataset.value }),
    lain(el, ctx) {
      const waiting = ctx.data.employees.filter((e) => e.status === 'active' && !e.user_id && e.email);
      const box = openPop(el, html`
        <a href="#/karyawan/impor">${icon('upload')}Impor Dari Excel</a>
        <button type="button" data-x="excel">${icon('download')}Unduh Data Karyawan</button>
        <button type="button" data-x="kode" ${!waiting.length && 'disabled'}>${icon('key')}Buat Kode Aktivasi (${waiting.length})</button>`);
      box?.addEventListener('click', (event) => {
        const kind = event.target.closest('[data-x]')?.dataset.x;
        if (kind === 'excel') exportEmployees(ctx.data.employees).catch(toastError);
        if (kind === 'kode') bulkCodes(waiting).catch(toastError);
      });
    },
  },
};

function filter(ctx, changes) {
  Object.assign(ctx.state, { page: 1 }, changes);
  ctx.part('list');
}

/** Kode aktivasi massal, langsung diunduh sebagai daftar untuk dibagikan */
async function bulkCodes(people) {
  const sure = await confirmDialog({ title: `Buat ${people.length} Kode Aktivasi?`, body: 'Daftar kode langsung terunduh sebagai Excel dan hanya bisa dilihat sekali. Kode lama yang belum dipakai tidak berlaku lagi.', yes: 'Buat Dan Unduh' });
  if (!sure) return;
  const codes = new Map((await issueCodes(people.map((e) => e.id))).map((c) => [c.employee_id, c.code]));
  const link = `${location.origin}${location.pathname}#/aktivasi`;
  await downloadXlsx(`Kode Aktivasi ${today()}.xlsx`, [{
    name: 'Kode Aktivasi', title: 'Kode Aktivasi PeopleHub', note: `Buka ${link}, lalu masukkan email dan kode. Berlaku 14 hari.`, freeze: 2,
    columns: [['ID', 11], ['Nama', 28], ['Departemen', 18], ['Email', 30], ['No HP', 16], ['Kode Aktivasi', 16]].map(([header, width]) => ({ header, width, type: 'text' })),
    rows: people.map((e) => [e.employee_no, e.full_name, e.department, e.email, e.phone, codes.get(e.id)]),
  }]);
  toast(`${codes.size} kode aktivasi dibuat.`);
}
