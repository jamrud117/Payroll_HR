import { html } from '../core/dom.js';
import { minuteOf, today } from '../core/clock.js';
import { addDays, diffDays, eachDay, monthEnd, monthStart } from '../core/date.js';
import { dateShort, dayMonth, duration, monthLong, number, timeOf } from '../core/format.js';
import { app, dayOn, isAdmin, isApprover, isWorkday } from '../core/store.js';
import { HAS_CLOCK, unitOf } from '../domain/status.js';
import { attendanceOf, attendanceOn, dailyStats, summaryOfMe } from '../services/attendance.js';
import { leaveBalances, listEmployees } from '../services/employees.js';
import { decide, pendingForMe } from '../services/requests.js';
import { stackedBars } from '../ui/chart.js';
import { clockActions, clockPanel, clockReady } from '../ui/clock-panel.js';
import { askDialog } from '../ui/dialog.js';
import { dayRow } from '../ui/day-row.js';
import { icon } from '../ui/icon.js';
import { attendancePill, empty, pageHead, person, stat } from '../ui/parts.js';
import { toast } from '../ui/toast.js';

const greeting = () => {
  const m = minuteOf();
  return m < 660 ? 'Selamat Pagi' : m < 900 ? 'Selamat Siang' : m < 1110 ? 'Selamat Sore' : 'Selamat Malam';
};

async function loadTeam() {
  const date = today();
  const [employees, records, pending, daily] = await Promise.all([listEmployees(), attendanceOn(date), pendingForMe(), dailyStats(addDays(date, -28), date)]);
  const byId = new Map(records.map((r) => [r.employee_id, r]));
  const people = employees.filter((e) => e.join_date <= date).map((e) => ({ ...e, record: byId.get(e.id) }));
  return { people, pending, daily };
}

export default {
  tables: ['attendance', 'leave_requests', 'overtime_requests', 'attendance_corrections'],

  async load() {
    const date = today();
    const [week, summary, balances, team] = await Promise.all([
      attendanceOf(app.me.id, addDays(date, -10), date),
      summaryOfMe(monthStart(date), monthEnd(date)),
      leaveBalances(+date.slice(0, 4), app.me.id),
      isApprover() ? loadTeam() : null,
    ]);
    return { week, summary, balance: balances[0], team, record: week.find((r) => r.work_date === date) };
  },

  view(data) {
    const { record, team } = data;
    const dots = team?.people.filter((p) => p.record?.clock_in).map(({ record: r, full_name: name }) => ({ minute: minuteOf(r.clock_in), late: r.late_minutes > 0, label: `${name}, ${timeOf(r.clock_in)}` }));
    return html`
      ${pageHead(`${greeting()}, ${app.me.full_name.split(' ')[0]}`, { note: unitOf(app.me) })}
      ${clockPanel({ record, dots: dots?.length ? dots : null, note: forgotten(data.week) })}
      ${team ? teamView(data) : employeeView(data)}`;
  },

  ready: clockReady,

  actions: {
    ...clockActions,
    async setujui(el, ctx) {
      await decide(el.dataset.kind, el.dataset.id, true);
      toast('Pengajuan disetujui.');
      await ctx.reload();
    },
    async tolak(el, ctx) {
      const note = await askDialog({ title: 'Tolak Pengajuan?', label: 'Alasan Penolakan', yes: 'Tolak', danger: true });
      if (note == null) return;
      await decide(el.dataset.kind, el.dataset.id, false, note);
      toast('Pengajuan ditolak.');
      await ctx.reload();
    },
  },
};

/** Hari kerja terakhir yang lupa absen pulang */
function forgotten(week) {
  const open = week.find((r) => r.work_date < today() && r.clock_in && !r.clock_out);
  return open && html`<span>${dayMonth(open.work_date)} belum ada jam pulang.</span><a href="#/pengajuan/baru/koreksi?tanggal=${open.work_date}">Ajukan Koreksi</a>`;
}

// Karyawan ------------------------------------------------------------------------------------------------

const QUICK = [
  ['cuti_tahunan', 'Cuti Tahunan', 'palm'], ['izin', 'Izin', 'request'], ['sakit', 'Sakit', 'heart'],
  ['lembur', 'Lembur', 'overtime'], ['koreksi', 'Koreksi Absen', 'clock'],
];

const monthStats = (s, balance) => html`<dl class="stats">
  ${stat('Hadir', s.hadir + s.setengah_hari, { unit: 'hari', dot: 'hadir' })}
  ${stat('Telat', s.late_count, { unit: s.late_minutes ? `kali, ${number(s.late_minutes)} mnt` : 'kali', dot: 'telat' })}
  ${stat('Izin, Sakit, Cuti', s.izin + s.sakit + s.cuti + s.cuti_khusus + s.cuti_pengganti, { unit: 'hari', dot: 'cuti' })}
  ${stat('Alfa', s.alfa, { unit: 'hari', dot: 'alfa' })}
  ${stat('Sisa Cuti', balance.remaining, { unit: `dari ${balance.quota + balance.adjustment} hari` })}
</dl>`;

function employeeView({ week, summary, balance }) {
  const date = today();
  const byDate = new Map(week.map((r) => [r.work_date, r]));
  const days = eachDay(addDays(date, -10), date).reverse().filter((d) => isWorkday(d) || byDate.has(d)).slice(0, 7);
  // Libur terdekat, ditambah jadwal khusus (misalnya puasa) yang mulai dalam 45 hari
  const agenda = [
    ...[...app.holidays.values()].filter((h) => h.holiday_date > date).slice(0, 3).map((h) => ({ date: h.holiday_date, title: h.name })),
    ...app.schedules.filter((s) => s.end_date && s.start_date > date && diffDays(date, s.start_date) <= 45).map((s) => ({ date: s.start_date, title: `Mulai Jam Kerja ${s.name}`, href: '#/panduan' })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return html`
    <section class="section"><div class="section-head"><h2>${monthLong(date)}</h2></div>${monthStats(summary, balance)}</section>
    <div class="columns">
      <section class="section">
        <div class="section-head"><h2>Hari Terakhir</h2><a class="link" href="#/absensi">Lihat Semua</a></div>
        <div class="list">${days.map((d) => dayRow(d, byDate.get(d)))}</div>
      </section>
      <div>
        <section class="section">
          <div class="section-head"><h2>Ajukan</h2><a class="link" href="#/pengajuan/baru">Jenis Lain</a></div>
          <div class="list">${QUICK.filter(([code]) => app.leaveTypes.get(code)?.is_active ?? true).map(([code, label, name]) => html`<a class="row" href="#/pengajuan/baru/${code}"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${label}</b></span>${icon('right')}</a>`)}</div>
        </section>
        ${agenda.length > 0 && html`<section class="section"><div class="section-head"><h2>Tanggal Penting</h2></div><div class="list">${agenda.map(agendaRow)}</div></section>`}
      </div>
    </div>`;
}

const agendaRow = (x) => {
  const content = html`<span class="row-main"><b>${x.title}</b><small>${dayMonth(x.date)}, ${diffDays(today(), x.date)} hari lagi</small></span>`;
  return x.href ? html`<a class="row" href="${x.href}">${content}${icon('right')}</a>` : html`<div class="row">${content}</div>`;
};

// HR dan atasan --------------------------------------------------------------------------------------------

function teamView({ team, summary, balance }) {
  const { people, pending, daily } = team;
  const date = today();
  const working = isWorkday(date);
  const started = minuteOf() >= dayOn(date).start;
  const present = people.filter((p) => p.record && HAS_CLOCK.has(p.record.status) && (p.record.clock_in || p.record.status !== 'hadir'));
  const late = people.filter((p) => p.record?.late_minutes > 0);
  const away = people.filter((p) => p.record && !HAS_CLOCK.has(p.record.status));
  const missing = working ? people.filter((p) => !p.record) : [];
  const history = daily.filter((d) => d.present + d.away + d.absent > 0);

  return html`
    <section class="section"><dl class="stats">
      ${stat('Sudah Masuk', present.length, { unit: `dari ${people.length}`, dot: 'hadir' })}
      ${stat('Telat', late.length, { dot: 'telat' })}
      ${stat('Izin, Sakit, Cuti', away.filter((p) => p.record.status !== 'alfa').length, { dot: 'cuti' })}
      ${stat('Alfa', away.filter((p) => p.record.status === 'alfa').length, { dot: 'alfa' })}
      ${working && stat('Belum Absen', missing.length)}
    </dl></section>
    <div class="columns">
      <div>
        ${isAdmin() && people.length <= 1 && starter()}
        <section class="section">
          <div class="section-head"><h2>Menunggu Persetujuan</h2>${pending.length > 0 && html`<a class="link" href="#/persetujuan">Lihat Semua (${pending.length})</a>`}</div>
          ${pending.length ? html`<div class="list">${pending.slice(0, 5).map(pendingRow)}</div>` : empty('Tidak Ada Yang Menunggu', 'Pengajuan baru langsung muncul di sini.', { name: 'approve' })}
        </section>
        ${attention(people)}
        ${history.length > 1 && html`<section class="section">
          <div class="section-head"><h2>Kehadiran 4 Minggu Terakhir</h2></div>
          ${stackedBars(history.map((d) => ({ label: String(+d.work_date.slice(8)), title: dayMonth(d.work_date), values: [d.present - d.late, d.late, d.away, d.absent] })), SERIES)}
          <p class="legend">${SERIES.map((s) => html`<span><i class="dot ${s.tone}"></i>${s.label}</span>`)}</p>
        </section>`}
      </div>
      <div>
        ${away.length > 0 && html`<section class="section"><div class="section-head"><h2>Tidak Masuk Hari Ini</h2></div>
          <div class="list">${away.slice(0, 8).map((p) => html`<div class="row"><span class="row-main">${person(p, { note: p.department })}</span>${attendancePill(p.record, app.leaveTypes)}</div>`)}</div></section>`}
        ${missing.length > 0 && html`<section class="section"><div class="section-head"><h2>${started ? 'Belum Absen' : 'Belum Datang'}</h2><a class="link" href="#/kehadiran">Lihat Kehadiran</a></div>
          <div class="list">${missing.slice(0, 6).map((p) => html`<div class="row"><span class="row-main">${person(p, { note: p.department || p.employee_no })}</span></div>`)}</div>
          ${missing.length > 6 && html`<p class="hint" style="margin-top:9px">Dan ${missing.length - 6} orang lagi.</p>`}</section>`}
        <section class="section"><div class="section-head"><h2>Saya, ${monthLong(date)}</h2><a class="link" href="#/absensi">Absensi Saya</a></div>
          <div class="list">
            <div class="row"><span class="row-main">Hadir</span><b>${summary.hadir + summary.setengah_hari} hari</b></div>
            <div class="row"><span class="row-main">Jam Kerja</span><b>${duration(summary.work_minutes)}</b></div>
            <div class="row"><span class="row-main">Sisa Cuti</span><b>${balance.remaining} hari</b></div>
          </div></section>
      </div>
    </div>`;
}

/** Langkah pertama untuk HR yang baru memasang aplikasi */
const starter = () => html`<section class="section" style="margin-bottom:36px"><div class="section-head"><h2>Mulai Dari Sini</h2></div><div class="list">${[
  ['#/pengaturan/jam-kerja', 'settings', 'Periksa Pengaturan', 'Jam kerja, lokasi absen, hari libur, dan aturan penggajian'],
  ['#/karyawan/impor', 'upload', 'Masukkan Karyawan', 'Impor dari Excel, atau tambahkan satu per satu di menu Karyawan'],
  [`#/karyawan/${app.me.id}/ubah`, 'user', 'Lengkapi Data Anda', 'Tanggal masuk, departemen, dan gaji Anda sendiri'],
  ['#/panduan', 'manual', 'Baca Panduan', 'Cara membagikan kode aktivasi sampai menutup gaji'],
].map(([href, name, title, note]) => html`<a class="row" href="${href}"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${title}</b><small>${note}</small></span>${icon('right')}</a>`)}</div></section>`;

const SERIES = [
  { label: 'Tepat Waktu', tone: 'hadir', color: '#1f8a5b' },
  { label: 'Telat', tone: 'telat', color: '#e8871e' },
  { label: 'Izin, Sakit, Cuti', tone: 'cuti', color: '#6f57c9' },
  { label: 'Alfa', tone: 'alfa', color: '#c9303c' },
];

const pendingRow = (r) => html`<div class="row" style="flex-wrap:wrap">
  <a class="row-main" href="${r.link}" style="text-decoration:none"><b>${r.employee.full_name}</b><small>${r.title}, ${r.when} (${r.amount})</small></a>
  <span style="display:flex;gap:7px"><button class="btn btn-quiet btn-sm" data-do="tolak" data-kind="${r.kind}" data-id="${r.id}">Tolak</button><button class="btn btn-sm" data-do="setujui" data-kind="${r.kind}" data-id="${r.id}">Setujui</button></span>
</div>`;

/** Hal yang mudah terlewat: kontrak yang hampir habis dan akun yang belum aktif */
function attention(people) {
  if (!isAdmin()) return '';
  const date = today();
  const ending = people.filter((p) => p.contract_end_date && diffDays(date, p.contract_end_date) <= 60).sort((a, b) => a.contract_end_date.localeCompare(b.contract_end_date));
  const inactive = people.filter((p) => !p.user_id).length;
  if (!ending.length && !inactive) return '';
  return html`<section class="section"><div class="section-head"><h2>Perlu Dicek</h2></div><div class="list">
    ${ending.slice(0, 4).map((p) => {
      const left = diffDays(date, p.contract_end_date);
      return html`<a class="row" href="#/karyawan/${p.id}"><span class="row-main"><b>Kontrak ${p.full_name}</b><small>${left < 0 ? `Habis ${dateShort(p.contract_end_date)}` : `Berakhir ${dateShort(p.contract_end_date)}, ${left} hari lagi`}</small></span>${icon('right')}</a>`;
    })}
    ${inactive > 0 && html`<a class="row" href="#/karyawan?akun=belum"><span class="row-main"><b>${inactive} Karyawan Belum Aktivasi</b><small>Buat dan bagikan kode aktivasinya</small></span>${icon('right')}</a>`}
  </div></section>`;
}

