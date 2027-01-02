import { $, html } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { thisMonth, today } from '../core/clock.js';
import { addDays, monthEnd, monthStart } from '../core/date.js';
import { dateLong, dateShort, dayMonth, fileSize, monthLong, rupiah, timeOf } from '../core/format.js';
import { app } from '../core/store.js';
import { signed } from '../domain/identity.js';
import { amountOf } from '../domain/payroll.js';
import { PER, salaryFields } from '../domain/rules.js';
import { EMPLOYMENT, roleOf } from '../domain/status.js';
import { attendanceOf, summaryOf } from '../services/attendance.js';
import { deleteEmployee, getEmployee, issueCodes, leaveBalances, resetAccess, saveQuota } from '../services/employees.js';
import { ACCEPT, openFile, removeFiles, upload } from '../services/files.js';
import { amountsOf } from '../services/payroll.js';
import { rulesFor } from '../services/rules.js';
import { confirmDialog, formDialog, openDialog } from '../ui/dialog.js';
import { field, section, validate } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { openPop } from '../ui/popover.js';
import { balanceStat, balanceView } from '../ui/leave-balance.js';
import { attendancePill, avatar, board, empty, notice, pairs, panel, pill, stat } from '../ui/parts.js';
import { toast, toastError } from '../ui/toast.js';
import { unitPath } from '../ui/unit.js';
import { stamps } from '../ui/trail.js';
import { tenure } from './profile.js';

export default {
  tables: ['attendance'],

  async load({ params: { id }, state }) {
    const date = today();
    state.year ??= +date.slice(0, 4);
    const [employee, recent, summary, balances, documents, quota, rules] = await Promise.all([
      getEmployee(id), attendanceOf(id, addDays(date, -21), date), summaryOf(id, monthStart(thisMonth()), monthEnd(thisMonth())), leaveBalances(state.year, id),
      run(db.from('employee_documents').select('*').eq('employee_id', id).order('created_at')), run(db.from('leave_quotas').select('*').eq('employee_id', id).eq('year', state.year).maybeSingle()),
      rulesFor(date),
    ]);
    return { employee, recent, summary, balance: balances[0], documents, quota, components: salaryFields(rules) };
  },

  view({ employee: e, recent, summary: s, balance, documents, quota, components }, { state }) {
    if (!e) return empty('Karyawan Tidak Ditemukan', '', { page: true, name: 'people', action: html`<a class="btn btn-quiet" href="#/karyawan">Ke Daftar Karyawan</a>` });
    const d = e.details;
    const amounts = amountsOf(e.salary);
    const active = e.status === 'active';
    return board(html`
      <header class="page-head"><div><a class="crumb" href="#/karyawan">${icon('back', 'icon-sm')}Karyawan</a>
        <div class="person" style="gap:1.6rem">${avatar(e.full_name, 'avatar-lg')}<span><h1 tabindex="-1">${e.full_name}</h1><p>${[e.employee_no, e.position].filter(Boolean).join(', ')}${!active && html` ${pill('Nonaktif')}`}</p><p>${unitPath(e.unit_id) || html`<a href="#/karyawan/${e.id}/ubah">Tempatkan Di Unit</a>`}</p></span></div></div>
        <div class="page-actions"><button class="btn btn-quiet" data-do="lain" aria-expanded="false">${icon('more')}Lainnya</button><a class="btn" href="#/karyawan/${e.id}/ubah">${icon('edit')}Ubah Data</a></div></header>
      ${active && !e.user_id && html`<div style="margin-bottom:2.4rem">${notice(e.email ? html`${e.full_name.split(' ')[0]} belum mengaktifkan akun. <button type="button" class="link" data-do="kode">Buat Kode Aktivasi</button>` : html`Belum ada email, jadi karyawan ini belum bisa masuk ke aplikasi. <a href="#/karyawan/${e.id}/ubah">Isi Email</a>`, { tone: 'warn', name: 'key' })}</div>`}
      ${s && html`<dl class="stats" style="margin-bottom:2.6rem">
        ${stat(`Hadir, ${monthLong(thisMonth())}`, s.hadir + s.setengah_hari, { unit: 'hari', dot: 'hadir' })}${stat('Telat', s.late_count, { unit: 'kali', dot: 'telat' })}
        ${stat('Izin, Sakit, Cuti', s.izin + s.sakit + s.cuti + s.cuti_khusus + s.cuti_pengganti, { unit: 'hari', dot: 'cuti' })}${stat('Alfa', s.alfa, { unit: 'hari', dot: 'alfa' })}${balance && balanceStat(balance)}</dl>`}
      ${section('Data Kerja', '', html`${pairs([['Status Kerja', EMPLOYMENT[e.employment_type]], ['Tanggal Masuk', dateLong(e.join_date)], ['Masa Kerja', tenure(e.join_date, e.resign_date ?? today())], e.contract_end_date && ['Akhir Kontrak', dateLong(e.contract_end_date)], e.resign_date && ['Tanggal Keluar', dateLong(e.resign_date)],
        ['Email Login', e.email], ['Nomor HP', e.phone], ['Peran Di Aplikasi', roleOf(e)], ['Akun', e.user_id ? 'Aktif' : 'Belum Aktif']].filter(Boolean))}${stamps(e, { made: 'Didaftarkan' })}`)}
      ${section('Gaji', 'Nilai acuan. Hasil akhirnya dihitung di slip gaji menurut hari kerja dan absensi.', html`${pairs(components.filter((c) => c.key === 'basicSalary' || amountOf(c, amounts)).map((c) => [c.note || c.label, html`${rupiah(amountOf(c, amounts))} <small class="muted">${PER[c.method]}</small>`]))}${stamps(e.salary, { made: 'Diisi', changed: 'Gaji diubah' })}`)}
      ${section('Data Pribadi', '', pairs([['Tempat, Tanggal Lahir', [d.birth_place, d.birth_date && dateShort(d.birth_date)].filter(Boolean).join(', ')], ['Alamat', d.address], ['NIK', d.nik], ['NPWP', d.npwp], ['Status PTKP', d.ptkp_status], ['BPJS Kesehatan', d.bpjs_health_no], ['BPJS Ketenagakerjaan', d.bpjs_employment_no],
        ['Rekening', [d.bank_name, d.bank_account_no].filter(Boolean).join(' ')], ['Atas Nama', d.bank_account_name], ['Kontak Darurat', [d.emergency_name, d.emergency_phone].filter(Boolean).join(', ')]]))}
      ${section('Dokumen', 'Kontrak, KTP, ijazah, dan lainnya. Hanya HR dan karyawan ini yang bisa membukanya.', html`
        ${documents.length > 0 && html`<div class="list" style="margin-bottom:1.4rem">${documents.map((x) => html`<div class="row"><span class="row-icon">${icon('file')}</span><button type="button" class="row-main link" style="text-align:left;text-decoration:none" data-do="buka" data-path="${x.path}"><b>${x.name}</b><small>${fileSize(x.size_bytes)}, ${x.made_by ? `diunggah ${signed(x.made_by)}` : dateShort(x.created_at.slice(0, 10))}</small></button><button type="button" class="icon-btn" data-do="hapusDokumen" data-id="${x.id}" data-path="${x.path}" data-name="${x.name}" aria-label="Hapus ${x.name}">${icon('trash')}</button></div>`)}</div>`}
        <label class="upload">${icon('upload')}<span><b>Unggah Dokumen</b><small class="muted">Foto atau PDF, maksimal 5 MB.</small></span><input type="file" accept="${ACCEPT}" data-change="unggah"></label>`)}`, html`
      ${balance && panel('Saldo Cuti', html`
        <div class="stepper" style="margin-bottom:1.4rem"><button type="button" class="icon-btn" data-do="tahun" data-value="-1" aria-label="Tahun Sebelumnya">${icon('left')}</button><b style="padding:0 .8rem">${state.year}</b><button type="button" class="icon-btn" data-do="tahun" data-value="1" aria-label="Tahun Berikutnya">${icon('right')}</button></div>
        ${balanceView(balance, { self: false })}
        <form data-do="saldo" class="stack" style="margin-top:1.8rem" novalidate><div class="grid">
          ${field({ name: 'quota', type: 'number', label: 'Hak Cuti', value: quota?.quota ?? e.leave_quota, min: 0, max: 60, suffix: 'hari', span: 6, required: true, help: 'Jatah cuti untuk tahun ini saja. Isi penuh walau hak cutinya belum mulai, karena aplikasi menahannya sampai tanggalnya.' })}
          ${field({ name: 'adjustment', type: 'number', label: 'Penyesuaian', value: balance.adjustment, min: -60, max: 60, suffix: 'hari', span: 6, required: true, help: 'Angka positif menambah saldo, misalnya sisa cuti tahun lalu. Angka negatif mengurangi, misalnya cuti yang sudah diambil sebelum memakai aplikasi.' })}</div>
          ${field({ name: 'note', label: 'Catatan', value: quota?.note })}<p><button class="btn btn-quiet btn-sm">Simpan Saldo</button></p>${stamps(quota, { made: 'Diatur' })}</form>`)}
      ${panel('Absensi 3 Minggu Terakhir', recent.length ? html`<div class="list">${recent.map((r) => dayLine(r))}</div>` : html`<p>Belum ada catatan.</p>`)}`);
  },

  actions: {
    kode: (el, ctx) => showCode(ctx.data.employee, async (id) => (await issueCodes([id]))[0].code),
    buka: (el) => openFile(el.dataset.path),
    tahun(el, ctx) {
      ctx.state.year += Number(el.dataset.value);
      return ctx.reload();
    },
    async saldo(form, ctx) {
      const d = validate(form);
      if (!d) return;
      await saveQuota({ employee_id: ctx.data.employee.id, year: ctx.state.year, quota: +d.quota, adjustment: +d.adjustment, note: d.note });
      toast('Saldo cuti disimpan.');
      await ctx.reload();
    },
    async unggah(input, ctx) {
      const [file] = input.files;
      if (!file) return;
      const result = await formDialog({ title: 'Unggah Dokumen', yes: 'Unggah', fields: field({ name: 'name', label: 'Nama Dokumen', value: file.name.replace(/\.[^.]+$/, ''), required: true }) });
      input.value = '';
      if (!result) return;
      const id = ctx.data.employee.id;
      const { path, size } = await upload(`dokumen/${id}`, file);
      await run(db.from('employee_documents').insert({ employee_id: id, name: result.data.name, path, size_bytes: size }));
      toast('Dokumen diunggah.');
      await ctx.reload();
    },
    async hapusDokumen(el, ctx) {
      if (!await confirmDialog({ title: 'Hapus Dokumen?', body: `${el.dataset.name} akan dihapus permanen.`, yes: 'Hapus', danger: true })) return;
      await run(db.from('employee_documents').delete().eq('id', el.dataset.id));
      await removeFiles([el.dataset.path]);
      toast('Dokumen dihapus.');
      await ctx.reload();
    },
    lain(el, ctx) {
      const e = ctx.data.employee;
      const box = openPop(el, html`
        <a href="#/kehadiran/catat?karyawan=${e.id}">${icon('attendance')}Catat Kehadiran</a><a href="#/pengaturan/libur/baru?karyawan=${e.id}">${icon('palm')}Atur Libur</a>
        ${e.user_id && e.id !== app.me.id && html`<button type="button" data-x="reset">${icon('key')}Reset Akses</button>`}
        ${e.id !== app.me.id && html`<hr><button type="button" class="danger" data-x="hapus">${icon('trash')}Hapus Karyawan</button>`}`);
      box?.addEventListener('click', (event) => {
        const kind = event.target.closest('[data-x]')?.dataset.x;
        if (kind === 'reset') reset(ctx).catch(toastError);
        if (kind === 'hapus') remove(ctx).catch(toastError);
      });
    },
  },
};

async function reset(ctx) {
  const e = ctx.data.employee;
  const sure = await confirmDialog({ title: `Reset Akses ${e.full_name}?`, body: 'Password lama langsung tidak berlaku. Karyawan membuat password baru dengan kode aktivasi yang akan ditampilkan.', yes: 'Reset Akses' });
  if (!sure) return;
  await showCode(e, resetAccess);
  await ctx.reload();
}

async function remove(ctx) {
  const e = ctx.data.employee;
  if (!await confirmDialog({ title: `Hapus ${e.full_name}?`, body: 'Hanya untuk data yang salah dibuat. Karyawan yang keluar cukup diubah statusnya menjadi Nonaktif supaya riwayatnya tetap ada.', yes: 'Hapus', danger: true })) return;
  await deleteEmployee(e.id);
  toast('Data karyawan dihapus.');
  ctx.go('/karyawan');
}

/** Tampilkan kode aktivasi sekali, siap disalin atau dikirim lewat WhatsApp */
async function showCode(employee, create) {
  const code = await create(employee.id);
  const link = `${location.origin}${location.pathname}#/aktivasi?email=${encodeURIComponent(employee.email)}&kode=${code}`;
  const text = `Halo ${employee.full_name}, akun ${app.settings.app_name} Anda sudah siap.\n\nBuka tautan ini untuk membuat password:\n${link}\n\nEmail: ${employee.email}\nKode aktivasi: ${code}\n\nKode berlaku 14 hari dan hanya untuk Anda.`;
  const phone = employee.phone.replace(/\D/g, '').replace(/^0/, '62');
  await openDialog(html`<div class="dialog-body"><h2>Kode Aktivasi</h2><p>Berikan kode ini kepada ${employee.full_name}. Kode hanya tampil sekali dan berlaku 14 hari.</p><code class="code code-big">${code}</code></div>
    <div class="dialog-foot"><button type="button" class="btn btn-quiet" data-copy>${icon('copy')}Salin Pesan</button>${phone && html`<a class="btn btn-quiet" href="https://wa.me/${phone}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${icon('chat')}WhatsApp</a>`}<button class="btn">Selesai</button></div>`, {
    onOpen: (box) => $('[data-copy]', box).addEventListener('click', async () => {
      await navigator.clipboard.writeText(text);
      toast('Pesan aktivasi disalin.');
    }),
  });
}

/** Satu hari absensi untuk panel yang sempit */
const dayLine = (r) => html`<div class="row"><span class="row-main"><b>${dayMonth(r.work_date)}</b><small>${r.clock_in ? `${timeOf(r.clock_in)} - ${timeOf(r.clock_out)}` : r.notes}</small></span><span class="row-tags">${attendancePill(r, app.leaveTypes)}</span></div>`;
