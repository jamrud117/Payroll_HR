import { $, html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { app } from '../core/store.js';
import { EMPLOYMENT, PTKP, ROLE } from '../domain/status.js';
import { getEmployee, listDepartments, saveEmployee } from '../services/employees.js';
import { checkbox, field, money, section, select, textarea, validate } from '../ui/form.js';
import { empty, pageHead } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const DETAIL = ['gender', 'birth_place', 'birth_date', 'address', 'nik', 'npwp', 'ptkp_status', 'bpjs_health_no', 'bpjs_employment_no', 'bpjs_health_enrolled', 'bpjs_jht_enrolled', 'bpjs_jp_enrolled', 'bank_name', 'bank_account_no', 'bank_account_name', 'emergency_name', 'emergency_phone'];
const SALARY = [
  ['basic_salary', 'Gaji Pokok'], ['position_allowance', 'Tunjangan Jabatan'], ['performance', 'Tunjangan Performa'], ['housing', 'Tunjangan Perumahan'],
  ['meal', 'Uang Makan Bulanan'], ['attendance_premium', 'Premi Kehadiran'], ['service', 'Tunjangan Service'],
];

export default {
  async load({ params }) {
    const [employee, departments] = await Promise.all([params.id ? getEmployee(params.id) : null, listDepartments()]);
    return { employee, departments, missing: params.id && !employee };
  },

  view({ employee: e, departments, missing }) {
    if (missing) return empty('Karyawan Tidak Ditemukan', '', { name: 'people' });
    const d = e?.details ?? { ptkp_status: 'TK/0', bpjs_health_enrolled: true, bpjs_jht_enrolled: true, bpjs_jp_enrolled: true };
    const s = e?.salary ?? { attendance_premium: 100000 };
    const f = (name, label, extra = {}) => field({ name, label, value: d[name], span: 6, ...extra });
    return html`
      ${pageHead(e ? `Ubah ${e.full_name}` : 'Tambah Karyawan', { back: e ? [`#/karyawan/${e.id}`, e.full_name] : ['#/karyawan', 'Karyawan'] })}
      <form data-do="simpan" novalidate><div class="form-cols"><div>
        ${section('Data Kerja', 'Dilihat oleh karyawan, atasannya, dan HR.', html`<div class="grid">
          ${field({ name: 'employee_no', label: 'ID Karyawan', required: true, value: e?.employee_no, span: 4 })}
          ${field({ name: 'full_name', label: 'Nama Lengkap', required: true, value: e?.full_name, span: 8 })}
          ${field({ name: 'email', type: 'email', label: 'Email Login', value: e?.email, span: 6, readonly: !!e?.user_id, help: e?.user_id ? 'Email akun yang sudah aktif tidak bisa diganti langsung. Reset akses karyawan ini dulu di halaman detailnya.' : 'Dipakai untuk masuk ke aplikasi. Karyawan tanpa email boleh memakai alamat dengan domain perusahaan, misalnya emp012@namaperusahaan.co.id. Tidak ada email yang dikirim ke sana, tetapi domainnya harus benar-benar ada.' })}
          ${field({ name: 'phone', type: 'tel', label: 'Nomor HP', value: e?.phone, span: 6 })}
          ${field({ name: 'department', label: 'Departemen', value: e?.department, span: 6, list: 'daftar-departemen', help: 'Pilih dari daftar, atau ketik nama baru untuk menambahkannya.' })}<datalist id="daftar-departemen">${departments.map((x) => html`<option value="${x.name}">`)}</datalist>
          ${field({ name: 'position', label: 'Jabatan', value: e?.position, span: 6 })}
          ${select({ name: 'employment_type', label: 'Status Kerja', value: e?.employment_type ?? 'tetap', options: Object.entries(EMPLOYMENT), span: 6, change: 'sesuaikan' })}
          ${field({ name: 'join_date', type: 'date', label: 'Tanggal Masuk', required: true, value: e?.join_date ?? today(), span: 6 })}
          <div class="c-6" data-contract>${field({ name: 'contract_end_date', type: 'date', label: 'Akhir Kontrak', value: e?.contract_end_date })}</div>
          ${field({ name: 'leave_quota', type: 'number', label: 'Jatah Cuti Setahun', value: e?.leave_quota ?? app.settings.annual_leave_quota, min: 0, max: 60, suffix: 'hari', span: 6, help: `Isi jatah penuhnya, juga untuk karyawan baru. Aplikasi menahannya sampai masa kerja ${app.settings.leave_min_service_months} bulan. Sebelum itu karyawan hanya bisa mengajukan Pinjam Cuti.` })}
          ${select({ name: 'role', label: 'Peran Di Aplikasi', value: e?.role ?? 'employee', options: Object.entries(ROLE).reverse(), span: 6, help: 'Karyawan: absen, mengajukan, dan melihat slipnya sendiri. Atasan: ditambah melihat kehadiran dan menyetujui pengajuan departemennya. HR: akses penuh termasuk gaji.' })}
          ${e && select({ name: 'status', label: 'Status Karyawan', value: e.status, options: [['active', 'Aktif'], ['inactive', 'Nonaktif (Keluar)']], span: 6, change: 'sesuaikan' })}
          ${e && html`<div class="c-6" data-resign>${field({ name: 'resign_date', type: 'date', label: 'Tanggal Keluar', value: e.resign_date ?? today() })}</div>`}
        </div>`)}
        ${section('Gaji Tetap Per Bulan', 'Dasar perhitungan payroll. Hanya HR dan karyawan ini yang bisa melihatnya.', html`<div class="grid">${SALARY.map(([name, label]) => money({ name, label, value: s[name], span: 6 }))}</div>`)}
        </div><div>
        ${section('Data Pribadi', 'Hanya HR dan karyawan ini yang bisa melihatnya.', html`<div class="grid">
          ${select({ name: 'gender', label: 'Jenis Kelamin', value: d.gender, options: [['', '-'], ['L', 'Laki-laki'], ['P', 'Perempuan']], span: 6 })}
          ${f('birth_place', 'Tempat Lahir')}${f('birth_date', 'Tanggal Lahir', { type: 'date' })}${f('nik', 'NIK (Nomor KTP)', { inputmode: 'numeric', maxlength: 20 })}
          ${textarea({ name: 'address', label: 'Alamat', value: d.address })}
          ${f('emergency_name', 'Nama Kontak Darurat')}${f('emergency_phone', 'Nomor Kontak Darurat', { type: 'tel' })}</div>`)}
        ${section('Pajak, BPJS, Dan Rekening', '', html`<div class="grid">
          ${select({ name: 'ptkp_status', label: 'Status PTKP', value: d.ptkp_status, options: PTKP, span: 6, help: 'TK: tidak kawin, K: kawin. Angka di belakang adalah jumlah tanggungan. Memakai keadaan pada 1 Januari tahun berjalan.' })}${f('npwp', 'NPWP')}
          ${f('bpjs_health_no', 'No. BPJS Kesehatan')}${f('bpjs_employment_no', 'No. BPJS Ketenagakerjaan')}
          <div class="field"><span class="label">Dipotong Iuran</span><div style="display:flex;gap:1rem 2.6rem;flex-wrap:wrap;padding-top:.3rem">${checkbox({ name: 'bpjs_health_enrolled', label: 'BPJS Kesehatan', checked: d.bpjs_health_enrolled })}${checkbox({ name: 'bpjs_jht_enrolled', label: 'JHT, JKK, Dan JKM', checked: d.bpjs_jht_enrolled })}${checkbox({ name: 'bpjs_jp_enrolled', label: 'Jaminan Pensiun', checked: d.bpjs_jp_enrolled })}</div></div>
          ${f('bank_name', 'Bank', { span: 4 })}${f('bank_account_no', 'Nomor Rekening', { span: 4, inputmode: 'numeric' })}${f('bank_account_name', 'Atas Nama', { span: 4 })}</div>`)}
        </div></div>
        <div class="form-foot"><a class="btn btn-quiet" href="${e ? `#/karyawan/${e.id}` : '#/karyawan'}">Batal</a><button class="btn">Simpan Karyawan</button></div>
      </form>`;
  },

  ready: (root) => adapt(root),

  actions: {
    sesuaikan: (el, ctx) => adapt(ctx.root),
    async simpan(form, ctx) {
      const data = validate(form, { resign_date: (d) => (d.status === 'inactive' && !d.resign_date ? 'Isi tanggal keluar.' : '') });
      if (!data) return;
      const { employee } = ctx.data;
      const pick = (keys) => Object.fromEntries(keys.map((k) => [k, data[k]]));
      const details = pick(DETAIL);
      const salary = pick(SALARY.map(([k]) => k));
      const rest = Object.fromEntries(Object.entries(data).filter(([k]) => !(k in details) && !(k in salary)));
      if (rest.employment_type === 'tetap') rest.contract_end_date = '';
      const id = await saveEmployee({ ...rest, id: employee?.id ?? null, details, salary });
      toast(employee ? 'Data karyawan disimpan.' : 'Karyawan ditambahkan. Buat kode aktivasinya supaya bisa masuk ke aplikasi.');
      ctx.go(`/karyawan/${id}`);
    },
  },
};

function adapt(root) {
  const contract = $('[data-contract]', root);
  if (!contract) return;
  contract.hidden = $('[name="employment_type"]', root).value === 'tetap';
  const resign = $('[data-resign]', root);
  if (resign) resign.hidden = $('[name="status"]', root).value !== 'inactive';
}
