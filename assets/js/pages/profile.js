import { html } from '../core/dom.js';
import { AppError, db, readable, run } from '../core/api.js';
import { today } from '../core/clock.js';
import { fullMonths } from '../core/date.js';
import { dateLong, dateShort } from '../core/format.js';
import { app } from '../core/store.js';
import { signed } from '../domain/identity.js';
import { EMPLOYMENT, roleOf } from '../domain/status.js';
import { getEmployee, leaveBalances, updateMyProfile } from '../services/employees.js';
import { openFile } from '../services/files.js';
import { field, password, section, textarea, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { balanceView } from '../ui/leave-balance.js';
import { avatar, board, pairs, panel } from '../ui/parts.js';
import { toast } from '../ui/toast.js';
import { unitPath } from '../ui/unit.js';

export const tenure = (join, until) => {
  const months = fullMonths(join, until);
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && `${y} tahun`, (m || !y) && `${m} bulan`].filter(Boolean).join(' ');
};

export default {
  async load() {
    const [me, documents, [balance]] = await Promise.all([getEmployee(app.me.id), run(db.from('employee_documents').select('*').eq('employee_id', app.me.id).order('created_at')), leaveBalances(+today().slice(0, 4), app.me.id)]);
    return { me, documents, balance };
  },

  view({ me, documents, balance }) {
    const d = me.details;
    return board(html`
      <header class="page-head"><div class="person" style="gap:1.6rem">${avatar(me.full_name, 'avatar-lg')}<span><h1 tabindex="-1">${me.full_name}</h1><p>${me.position || me.employee_no}</p><p>${unitPath(me.unit_id)}</p></span></div>
        <div class="page-actions"><button class="btn btn-quiet" data-do="keluar">${icon('logout')}Keluar</button></div></header>
      ${section('Data Kerja', 'Dikelola oleh HR.', pairs([
        ['ID Karyawan', me.employee_no], ['Email Login', me.email], ['Peran Di Aplikasi', roleOf(me)], ['Status', EMPLOYMENT[me.employment_type]],
        ['Tanggal Masuk', dateLong(me.join_date)], ['Masa Kerja', tenure(me.join_date, today())], me.contract_end_date && ['Akhir Kontrak', dateShort(me.contract_end_date)],
      ].filter(Boolean)))}
      ${section('Data Pribadi', 'Hubungi HR bila ada yang perlu diperbaiki.', pairs([
        ['Tempat, Tanggal Lahir', [d.birth_place, d.birth_date && dateShort(d.birth_date)].filter(Boolean).join(', ')], ['NIK', d.nik], ['NPWP', d.npwp], ['Status Pajak (PTKP)', d.ptkp_status],
        ['BPJS Kesehatan', d.bpjs_health_no], ['BPJS Ketenagakerjaan', d.bpjs_employment_no], ['Rekening', [d.bank_name, d.bank_account_no].filter(Boolean).join(' ')],
      ]))}
      <form data-do="simpan" novalidate>${section('Kontak', 'Bisa Anda perbarui sendiri.', html`<div class="grid">
        ${field({ name: 'phone', type: 'tel', label: 'Nomor HP', value: me.phone, autocomplete: 'tel', span: 6 })}
        ${textarea({ name: 'address', label: 'Alamat Tinggal', value: d.address })}
        ${field({ name: 'emergency_name', label: 'Nama Kontak Darurat', value: d.emergency_name, span: 6 })}
        ${field({ name: 'emergency_phone', type: 'tel', label: 'Nomor Kontak Darurat', value: d.emergency_phone, span: 6 })}</div>
        <p style="margin-top:1.8rem"><button class="btn">Simpan Kontak</button></p>`)}</form>`, html`
      ${balance && panel('Cuti Tahunan', balanceView(balance), ['#/pengajuan', 'Pengajuan Saya'])}
      ${documents.length > 0 && panel('Dokumen', html`<div class="list">${documents.map((x) => html`<button class="row" type="button" data-do="buka" data-path="${x.path}"><span class="row-icon">${icon('file')}</span><span class="row-main"><b>${x.name}</b><small>${x.made_by ? `Diunggah ${signed(x.made_by)}` : dateShort(x.created_at.slice(0, 10))}</small></span>${icon('right')}</button>`)}</div><p class="hint" style="margin-top:.9rem">Hanya Anda dan HR yang bisa membukanya.</p>`)}
      ${panel('Ganti Password', html`<form data-do="password" class="stack" novalidate><input type="hidden" autocomplete="username" value="${me.email}">
        ${password({ name: 'old', label: 'Password Sekarang', autocomplete: 'current-password' })}
        ${password({ name: 'new', label: 'Password Baru', hint: 'Minimal 8 karakter, campur huruf dan angka.' })}
        <p><button class="btn btn-quiet">Ganti Password</button></p></form>`)}`, 'form');
  },

  actions: {
    keluar: () => db.auth.signOut(),
    buka: (el) => openFile(el.dataset.path),
    async simpan(form, ctx) {
      const d = validate(form);
      if (!d) return;
      await updateMyProfile({ p_phone: d.phone, p_address: d.address, p_emergency_name: d.emergency_name, p_emergency_phone: d.emergency_phone });
      toast('Kontak diperbarui.');
      await ctx.reload();
    },
    async password(form) {
      const d = validate(form, { new: ({ new: p }) => (p.length < 8 || !/\d/.test(p) || !/[a-z]/i.test(p) ? 'Minimal 8 karakter, campur huruf dan angka.' : '') });
      if (!d) return;
      const check = await db.auth.signInWithPassword({ email: app.me.email, password: d.old });
      if (check.error) throw new AppError(check.error.status === 400 ? 'Password sekarang salah.' : readable(check.error));
      await run(db.auth.updateUser({ password: d.new }));
      form.reset();
      toast('Password diganti.');
    },
  },
};
