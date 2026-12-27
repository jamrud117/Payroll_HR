import { html } from '../core/dom.js';
import { today } from '../core/clock.js';
import { dateLong, duration, timeOf } from '../core/format.js';
import { app, holidayOn, isAdmin, isWorkday } from '../core/store.js';
import { HAS_CLOCK, STATUS } from '../domain/status.js';
import { attendanceOn, deleteAttendance } from '../services/attendance.js';
import { listEmployees } from '../services/employees.js';
import { confirmDialog } from '../ui/dialog.js';
import { optionList, searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { openPop } from '../ui/popover.js';
import { attendancePill, dateStepper, empty, notice, pageHead, paginate, person, pill } from '../ui/parts.js';
import { miniRail } from '../ui/rail.js';
import { toast } from '../ui/toast.js';

export const attendanceTabs = (active) => html`<div class="tabs"><a href="#/kehadiran" ${active === 'harian' && html`aria-current="page"`}>Harian</a><a href="#/kehadiran/rekap" ${active === 'rekap' && html`aria-current="page"`}>Rekap Bulanan</a></div>`;

const GROUPS = [
  ['semua', 'Semua', () => true],
  ['hadir', 'Hadir', (r) => r && HAS_CLOCK.has(r.status)],
  ['telat', 'Telat', (r) => r?.late_minutes > 0],
  ['pergi', 'Izin, Sakit, Cuti', (r) => r && !HAS_CLOCK.has(r.status) && r.status !== 'alfa'],
  ['alfa', 'Alfa', (r) => r?.status === 'alfa'],
  ['kosong', '', (r) => !r], // namanya menurut harinya: Belum Absen, Tanpa Catatan, atau Libur
];

export default {
  tables: ['attendance'],

  async load({ query }) {
    const date = query.tanggal || today();
    const [employees, records] = await Promise.all([listEmployees({ activeOnly: false }), attendanceOn(date)]);
    const byId = new Map(records.map((r) => [r.employee_id, r]));
    const people = employees.filter((e) => byId.has(e.id) || (e.status === 'active' && e.join_date <= date)).map((e) => ({ ...e, record: byId.get(e.id) }));
    return { date, people, departments: [...new Set(people.map((p) => p.department).filter(Boolean))].sort() };
  },

  view({ date, departments }, { state }, parts) {
    const off = !isWorkday(date);
    return html`
      ${pageHead('Kehadiran', { actions: isAdmin() && html`<a class="btn btn-quiet" href="#/kehadiran/alfa">${icon('userx')}Tandai Alfa</a><a class="btn" href="#/kehadiran/catat?tanggal=${date}">${icon('plus')}Catat Kehadiran</a>` })}
      ${attendanceTabs('harian')}
      <div class="filters">${dateStepper(date)}${searchBox({ value: state.q, placeholder: 'Cari Karyawan', input: 'cari' })}
        ${departments.length > 1 && html`<select class="input input-sm" aria-label="Departemen" data-change="departemen">${optionList([['', 'Semua Departemen'], ...departments], state.dept)}</select>`}</div>
      ${off && html`<div style="margin-bottom:1.4rem">${notice(holidayOn(date) ? `${dateLong(date)} libur: ${holidayOn(date).name}.` : `${dateLong(date)} bukan hari kerja.`, { name: 'calendar' })}</div>`}
      ${parts.list}`;
  },

  parts: {
    list({ people, date }, { state }) {
      const words = (state.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const found = people.filter((p) => (!state.dept || p.department === state.dept) && words.every((w) => `${p.full_name} ${p.employee_no}`.toLowerCase().includes(w)));
      const group = GROUPS.find(([key]) => key === state.group) ?? GROUPS[0];
      const { rows, bar } = paginate(found.filter((p) => group[2](p.record)), state.page, 40);
      const live = date === today();
      const blank = !isWorkday(date) ? 'Libur' : live ? 'Belum Absen' : 'Tanpa Catatan';
      return html`
        <div class="chips" style="margin-bottom:1.4rem">${GROUPS.map(([key, label, test]) => html`<button type="button" class="chip" data-do="kelompok" data-value="${key}" aria-pressed="${key === group[0]}">${key === 'kosong' ? blank : label} <span class="n">${found.filter((p) => test(p.record)).length}</span></button>`)}</div>
        ${rows.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Karyawan</th><th>Departemen</th><th class="roomy-only">Jabatan</th><th style="width:26%">Jam Di Tempat</th><th>Masuk</th><th>Pulang</th><th class="roomy-only">Jam Kerja</th><th>Status</th>${isAdmin() && html`<th><span class="sr-only">Tindakan</span></th>`}</tr></thead>
          <tbody>${rows.map((p) => {
            const r = p.record;
            return html`<tr ${isAdmin() && html`data-href="#/kehadiran/catat?tanggal=${date}&karyawan=${p.id}"`}><td>${person(p, { href: isAdmin() && `#/karyawan/${p.id}` })}</td><td class="desktop-only">${p.department || '-'}</td><td class="roomy-only">${p.position || '-'}</td>
              <td class="wide">${r?.clock_in ? miniRail(r, { live: live && !r.clock_out }) : r?.notes && html`<span class="muted">${r.notes}</span>`}</td>
              <td data-label="Masuk">${r?.clock_in && timeOf(r.clock_in)}${r?.clock_in_distance != null && html`<small>${r.clock_in_distance} m dari kantor</small>`}</td><td data-label="Pulang">${r?.clock_in && timeOf(r.clock_out)}</td><td class="roomy-only nowrap">${r?.work_minutes > 0 && duration(r.work_minutes)}</td>
              <td class="up">${r ? attendancePill(r, app.leaveTypes) : pill(blank)}</td>
              ${isAdmin() && html`<td class="actions desktop-only"><button class="icon-btn" data-do="menu" data-id="${p.id}" aria-label="Tindakan Untuk ${p.full_name}" style="display:inline-grid">${icon('more')}</button></td>`}</tr>`;
          })}</tbody></table></div>${bar}` : empty('Tidak Ada Yang Cocok', 'Ubah penyaring atau kata pencarian.', { name: 'search' })}`;
    },
  },

  actions: {
    tanggal: (el, ctx) => (el.dataset.value ?? el.value) && ctx.setQuery({ tanggal: el.dataset.value ?? el.value }),
    cari: (el, ctx) => filter(ctx, { q: el.value }),
    departemen: (el, ctx) => filter(ctx, { dept: el.value }),
    kelompok: (el, ctx) => filter(ctx, { group: el.dataset.value }),
    halaman: (el, ctx) => filter(ctx, { page: +el.dataset.value }),
    menu(el, ctx) {
      const { date, people } = ctx.data;
      const p = people.find((x) => x.id === el.dataset.id);
      const box = openPop(el, html`<a href="#/kehadiran/catat?tanggal=${date}&karyawan=${p.id}">${icon('edit')}${p.record ? 'Ubah Catatan' : 'Catat Kehadiran'}</a>
        ${p.record?.request_id && html`<a href="#/pengajuan/leave/${p.record.request_id}">${icon('request')}Lihat Pengajuan</a>`}
        ${p.record && html`<hr><button type="button" class="danger" data-delete>${icon('trash')}Hapus Catatan</button>`}`);
      box?.querySelector('[data-delete]')?.addEventListener('click', async () => {
        const sure = await confirmDialog({ title: 'Hapus Catatan Absensi?', body: `${p.full_name}, ${dateLong(date)}, ${STATUS[p.record.status].label}. Penghapusan tercatat di Riwayat Perubahan.`, yes: 'Hapus', danger: true });
        if (!sure) return;
        try {
          await deleteAttendance(p.record.id);
          toast('Catatan dihapus.');
          await ctx.reload();
        } catch (error) {
          toast(error.message, { error: true });
        }
      });
    },
  },
};

function filter(ctx, changes) {
  Object.assign(ctx.state, { page: 1 }, changes);
  ctx.part('list');
}
