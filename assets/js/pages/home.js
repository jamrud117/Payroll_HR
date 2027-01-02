import { html } from '../core/dom.js';
import { minuteOf, today } from '../core/clock.js';
import { addDays, diffDays, eachDay, monthEnd, monthStart } from '../core/date.js';
import { dateShort, dayMonth, duration, monthLong, number, timeOf } from '../core/format.js';
import { app, dayOn, isAdmin, isLead, isWorkday, leaveStart, loadDays } from '../core/store.js';
import { HAS_CLOCK, unitOf } from '../domain/status.js';
import { attendanceOf, attendanceOn, dailyStats, summaryOf } from '../services/attendance.js';
import { leaveBalances, listEmployees } from '../services/employees.js';
import { listPosts } from '../services/posts.js';
import { decide, requestsForMe } from '../services/requests.js';
import { agendaPanel } from '../ui/agenda.js';
import { stackedBars } from '../ui/chart.js';
import { clockActions, clockPanel, clockReady } from '../ui/clock-panel.js';
import { askDialog } from '../ui/dialog.js';
import { dayRow } from '../ui/day-row.js';
import { icon } from '../ui/icon.js';
import { balanceStat, balanceView } from '../ui/leave-balance.js';
import { attendancePill, board, empty, pageHead, panel, person, stat } from '../ui/parts.js';
import { postRow } from '../ui/post-row.js';
import { toast } from '../ui/toast.js';

const greeting = () => {
  const m = minuteOf();
  return m < 660 ? 'Selamat Pagi' : m < 900 ? 'Selamat Siang' : m < 1110 ? 'Selamat Sore' : 'Selamat Malam';
};

async function loadTeam() {
  const date = today();
  const [employees, records, pending, daily] = await Promise.all([listEmployees(), attendanceOn(date), requestsForMe(), dailyStats(addDays(date, -28), date), loadDays(date, date)]);
  const byId = new Map(records.map((r) => [r.employee_id, r]));
  // Yang sedang diliburkan HR tidak ikut dihitung, kecuali ia tetap datang
  const people = employees.filter((e) => e.join_date <= date && (byId.has(e.id) || isWorkday(date, e.id) || !isWorkday(date, null))).map((e) => ({ ...e, record: byId.get(e.id), works: isWorkday(date, e.id) }));
  return { people, pending, daily };
}

export default {
  tables: ['attendance', 'leave_requests', 'overtime_requests', 'attendance_corrections', 'posts'],

  async load() {
    const date = today();
    const [week, summary, [balance], posts, team, turn] = await Promise.all([
      attendanceOf(app.me.id, addDays(date, -14), date),
      summaryOf(app.me.id, monthStart(date), monthEnd(date)),
      leaveBalances(+date.slice(0, 4), app.me.id),
      listPosts({ limit: 4 }),
      isLead() ? loadTeam() : null,
      // Karyawan yang ditunjuk di template persetujuan
      !isLead() && app.approver ? requestsForMe() : [],
    ]);
    return { week, summary, balance, posts: posts.rows, team, turn, record: week.find((r) => r.work_date === date) };
  },

  view(data) {
    const { record, team } = data;
    const dots = team?.people.filter((p) => p.record?.clock_in).map(({ record: r, full_name: name }) => ({ minute: minuteOf(r.clock_in), late: r.late_minutes > 0, label: `${name}, ${timeOf(r.clock_in)}` }));
    const { main, side } = team ? teamView(data) : employeeView(data);
    return board(html`
      ${pageHead(`${greeting()}, ${app.me.full_name.split(' ')[0]}`, { note: unitOf(app.me) })}
      ${clockPanel({ record, dots: dots?.length ? dots : null, note: forgotten(data.week) })}
      ${main}`, side);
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

const news = (posts) => html`<section class="section"><div class="section-head"><h2>Informasi Terbaru</h2><a class="link" href="#/informasi">Lihat Semua</a></div>
  ${posts.length ? html`<div class="feed is-single">${posts.map((p) => postRow(p))}</div>` : empty('Belum Ada Informasi', 'Kabar libur, peraturan baru, dan acara dari HR atau rekan kerja muncul di sini.', { name: 'news', action: html`<a class="btn btn-quiet" href="#/informasi/baru">Tulis Informasi</a>` })}</section>`;

// Karyawan ------------------------------------------------------------------------------------------------

const QUICK = [
  ['cuti_tahunan', 'Cuti Tahunan', 'palm'], ['izin', 'Izin', 'request'], ['sakit', 'Sakit', 'heart'],
  ['lembur', 'Lembur', 'overtime'], ['koreksi', 'Koreksi Absen', 'clock'],
];

/** Pengajuan yang paling sering dipakai. Yang belum punya hak cuti melihat Pinjam Cuti sebagai gantinya. */
function shortcuts() {
  const borrowing = leaveStart(app.me.join_date) > today();
  return QUICK.filter(([code]) => (app.leaveTypes.get(code)?.is_active ?? true) && !(code === 'cuti_tahunan' && borrowing && !app.settings.leave_advance_max))
    .map(([code, label, name]) => (code === 'cuti_tahunan' && borrowing ? [code, 'Pinjam Cuti', 'borrow'] : [code, label, name]));
}

/** Absensi sendiri pada tujuh hari kerja terakhir */
function recentDays(week, title = 'Hari Terakhir') {
  const date = today();
  const byDate = new Map(week.map((r) => [r.work_date, r]));
  const days = eachDay(addDays(date, -14), date).reverse().filter((d) => d >= app.me.join_date && (isWorkday(d) || byDate.has(d))).slice(0, 7);
  return html`<section class="section">
    <div class="section-head"><h2>${title}</h2><a class="link" href="#/absensi">Lihat Semua</a></div>
    ${days.length ? html`<div class="list">${days.map((d) => dayRow(d, byDate.get(d)))}</div>` : html`<p class="muted">Catatan absensi Anda mulai muncul di sini.</p>`}
  </section>`;
}

function employeeView({ week, summary: s, balance, posts, turn }) {
  const quick = shortcuts();
  return {
    main: html`
      <nav class="quick when-stacked" aria-label="Ajukan">${quick.map(([code, label, name]) => html`<a href="#/pengajuan/baru/${code}">${icon(name)}${label}</a>`)}<a href="#/pengajuan/baru">${icon('more')}Jenis Lain</a></nav>
      ${turn.length > 0 && html`<section class="section"><div class="section-head"><h2>Menunggu Persetujuan Anda</h2><a class="link" href="#/persetujuan">Lihat Semua (${turn.length})</a></div><div class="list">${turn.slice(0, 3).map(pendingRow)}</div></section>`}
      <section class="section"><div class="section-head"><h2>${monthLong(today())}</h2></div><dl class="stats">
        ${stat('Hadir', s.hadir + s.setengah_hari, { unit: 'hari', dot: 'hadir' })}
        ${stat('Telat', s.late_count, { unit: s.late_minutes ? `kali, ${number(s.late_minutes)} mnt` : 'kali', dot: 'telat' })}
        ${stat('Izin, Sakit, Cuti', s.izin + s.sakit + s.cuti + s.cuti_khusus + s.cuti_pengganti, { unit: 'hari', dot: 'cuti' })}
        ${stat('Alfa', s.alfa, { unit: 'hari', dot: 'alfa' })}
        ${stat('Jam Kerja', duration(s.work_minutes))}
      </dl></section>
      <div class="columns is-even">
        ${news(posts)}
        ${recentDays(week)}
      </div>`,
    side: html`
      <div class="when-side">${panel('Ajukan', html`<div class="list">${quick.map(([code, label, name]) => html`<a class="row" href="#/pengajuan/baru/${code}"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${label}</b></span>${icon('right')}</a>`)}</div>`, ['#/pengajuan/baru', 'Jenis Lain'])}</div>
      ${panel('Cuti Tahunan', balanceView(balance), ['#/pengajuan', 'Pengajuan Saya'])}
      ${agendaPanel()}`,
  };
}

// HR dan atasan --------------------------------------------------------------------------------------------

function teamView({ team, week, summary, balance, posts }) {
  const { people, pending, daily } = team;
  const date = today();
  const working = people.some((p) => p.works);
  const started = minuteOf() >= dayOn(date).start;
  const present = people.filter((p) => p.record && HAS_CLOCK.has(p.record.status) && (p.record.clock_in || p.record.status !== 'hadir'));
  const late = people.filter((p) => p.record?.late_minutes > 0);
  const away = people.filter((p) => p.record && !HAS_CLOCK.has(p.record.status));
  const missing = people.filter((p) => !p.record && p.works);
  const history = daily.filter((d) => d.present + d.away + d.absent > 0);

  const chart = history.length > 1 && html`<section class="section">
    <div class="section-head"><h2>Kehadiran 4 Minggu Terakhir</h2></div>
    ${stackedBars(history.map((d) => ({ label: String(+d.work_date.slice(8)), title: dayMonth(d.work_date), values: [d.present - d.late, d.late, d.away, d.absent] })), SERIES)}
    <p class="legend">${SERIES.map((s) => html`<span><i class="dot ${s.tone}"></i>${s.label}</span>`)}</p>
  </section>`;
  // Hari libur, atau semua sudah hadir: kolom kanannya diisi grafik supaya tidak kosong
  const absent = [
    away.length > 0 && html`<section class="section"><div class="section-head"><h2>Tidak Masuk Hari Ini</h2></div>
      <div class="list">${away.slice(0, 8).map((p) => html`<div class="row"><span class="row-main">${person(p, { note: p.department })}</span>${attendancePill(p.record, app.leaveTypes)}</div>`)}</div></section>`,
    missing.length > 0 && html`<section class="section"><div class="section-head"><h2>${started ? 'Belum Absen' : 'Belum Datang'}</h2><a class="link" href="#/kehadiran">Lihat Kehadiran</a></div>
      <div class="list">${missing.slice(0, 6).map((p) => html`<div class="row"><span class="row-main">${person(p, { note: p.department || p.employee_no })}</span></div>`)}</div>
      ${missing.length > 6 && html`<p class="hint" style="margin-top:.9rem">Dan ${missing.length - 6} orang lagi.</p>`}</section>`,
  ].filter(Boolean);

  return {
    main: html`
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
          ${absent.length > 0 && chart}
        </div>
        <div>${absent.length ? absent : chart || recentDays(week, 'Absensi Saya')}</div>
      </div>`,
    side: html`
      ${panel('Informasi', html`<div class="feed is-single">
        ${app.pendingPosts > 0 && html`<a class="row" href="#/informasi?tab=antrean"><span class="row-main"><b>${app.pendingPosts} Tulisan Menunggu Persetujuan</b><small>Baca, lalu setujui supaya tampil</small></span>${icon('right')}</a>`}
        ${posts.slice(0, 3).map((p) => postRow(p, { brief: true }))}</div>${!posts.length && !app.pendingPosts && html`<p>Belum ada informasi. <a class="link" href="#/informasi/baru">Tulis Yang Pertama</a></p>`}`, ['#/informasi', 'Lihat Semua'])}
      ${attention(people)}
      ${agendaPanel()}
      ${panel(`Saya, ${monthLong(date)}`, html`<div class="list">
        <div class="row"><span class="row-main">Hadir</span><b>${summary.hadir + summary.setengah_hari} hari</b></div>
        <div class="row"><span class="row-main">Jam Kerja</span><b>${duration(summary.work_minutes)}</b></div></div>
        <dl class="stats" style="margin-top:1.6rem">${balanceStat(balance)}</dl>`, ['#/absensi', 'Absensi Saya'])}`,
  };
}

/** Langkah pertama untuk HR yang baru memasang aplikasi */
const starter = () => html`<section class="section" style="margin-bottom:3.6rem"><div class="section-head"><h2>Mulai Dari Sini</h2></div><div class="list">${[
  ['#/pengaturan/jam-kerja', 'settings', 'Periksa Pengaturan', 'Jam kerja, lokasi absen, hari libur, dan aturan penggajian'],
  ['#/pengaturan/struktur', 'building', 'Susun Struktur Organisasi', 'Divisi, departemen, dan seksi tempat karyawan bekerja'],
  ['#/karyawan/impor', 'upload', 'Masukkan Karyawan', 'Impor dari Excel, atau tambahkan satu per satu di menu Karyawan'],
  [`#/karyawan/${app.me.id}/ubah`, 'user', 'Lengkapi Data Anda', 'Tanggal masuk, unit, dan gaji Anda sendiri'],
  ['#/panduan', 'manual', 'Baca Panduan', 'Cara membagikan kode aktivasi sampai menutup gaji'],
].map(([href, name, title, note]) => html`<a class="row" href="${href}"><span class="row-icon">${icon(name)}</span><span class="row-main"><b>${title}</b><small>${note}</small></span>${icon('right')}</a>`)}</div></section>`;

const SERIES = [
  { label: 'Tepat Waktu', tone: 'hadir' },
  { label: 'Telat', tone: 'telat' },
  { label: 'Izin, Sakit, Cuti', tone: 'cuti' },
  { label: 'Alfa', tone: 'alfa' },
];

const pendingRow = (r) => html`<div class="row row-act">
  <a class="row-main" href="${r.link}"><b>${r.employee.full_name}</b><small>${r.title}, ${r.when} (${r.amount})</small></a>
  <span class="row-buttons"><button class="btn btn-quiet btn-sm" data-do="tolak" data-kind="${r.kind}" data-id="${r.id}">Tolak</button><button class="btn btn-sm" data-do="setujui" data-kind="${r.kind}" data-id="${r.id}">Setujui</button></span>
</div>`;

/** Hal yang mudah terlewat: kontrak yang hampir habis dan akun yang belum aktif */
function attention(people) {
  if (!isAdmin()) return '';
  const date = today();
  const ending = people.filter((p) => p.contract_end_date && diffDays(date, p.contract_end_date) <= 60).sort((a, b) => a.contract_end_date.localeCompare(b.contract_end_date));
  const inactive = people.filter((p) => !p.user_id).length;
  if (!ending.length && !inactive) return '';
  return panel('Perlu Dicek', html`<div class="list">
    ${ending.slice(0, 4).map((p) => {
      const left = diffDays(date, p.contract_end_date);
      return html`<a class="row" href="#/karyawan/${p.id}"><span class="row-main"><b>Kontrak ${p.full_name}</b><small>${left < 0 ? `Habis ${dateShort(p.contract_end_date)}` : `Berakhir ${dateShort(p.contract_end_date)}, ${left} hari lagi`}</small></span>${icon('right')}</a>`;
    })}
    ${inactive > 0 && html`<a class="row" href="#/karyawan?akun=belum"><span class="row-main"><b>${inactive} Karyawan Belum Aktivasi</b><small>Buat dan bagikan kode aktivasinya</small></span>${icon('right')}</a>`}
  </div>`);
}
