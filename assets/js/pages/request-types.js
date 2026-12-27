import { html } from '../core/dom.js';
import { app, isAdmin } from '../core/store.js';
import { icon } from '../ui/icon.js';
import { pageHead } from '../ui/parts.js';

const COMMON = ['cuti_tahunan', 'izin', 'sakit', 'setengah_hari', 'izin_tanpa_upah'];
const WORK = ['dinas', 'training', 'cuti_pengganti'];
const ICONS = { cuti: 'palm', sakit: 'heart', izin: 'request', setengah_hari: 'half', dinas: 'briefcase', training: 'school', cuti_pengganti: 'swap', cuti_khusus: 'star' };

const row = (href, name, title, note) => html`<a class="row" href="${href}"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${title}</b><small>${note}</small></span>${icon('right')}</a>`;
const typeRow = (t) => row(`#/pengajuan/baru/${t.code}`, ICONS[t.attendance_status], t.name, `${t.description}${t.max_days && t.attendance_status === 'cuti_khusus' && !/hari|bulan/.test(t.description) ? ` Paling lama ${t.max_days} hari.` : ''}`);
const block = (title, content) => html`<section class="section"><div class="section-head"><h2>${title}</h2></div><div class="types">${content}</div></section>`;

export default {
  view() {
    const types = [...app.leaveTypes.values()].filter((t) => t.is_active && (t.employee_can_request || isAdmin()));
    const rest = types.filter((t) => !COMMON.includes(t.code) && !WORK.includes(t.code));
    const take = (codes) => types.filter((t) => codes.includes(t.code)).map(typeRow);
    return html`
      ${pageHead('Buat Pengajuan', { back: ['#/pengajuan', 'Pengajuan'], note: 'Pilih jenisnya. Pengajuan langsung terkirim ke atasan dan HR.' })}
      ${block('Tidak Masuk Kerja', take(COMMON))}
      ${block('Jam Kerja', html`
        ${row('#/pengajuan/baru/lembur', 'overtime', 'Lembur', 'Bekerja di luar jam kerja atau di hari libur.')}
        ${row('#/pengajuan/baru/koreksi', 'clock', 'Koreksi Absen', 'Lupa absen atau jamnya salah.')}
        ${take(WORK)}`)}
      ${rest.length > 0 && block('Cuti Khusus', rest.map(typeRow))}
      ${isAdmin() && block('Khusus HR', html`
        ${row('#/kehadiran/catat', 'edit', 'Catat Kehadiran Atau Alfa', 'Isi status hadir, izin, sakit, cuti, atau alfa untuk karyawan mana pun.')}
        ${row('#/kehadiran/alfa', 'userx', 'Tandai Alfa Sekaligus', 'Cari hari kerja tanpa catatan, lalu tandai sebagai alfa.')}`)}`;
  },
};
