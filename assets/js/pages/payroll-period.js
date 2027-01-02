import { html } from '../core/dom.js';
import { addDays } from '../core/date.js';
import { today } from '../core/clock.js';
import { dateRange, dateShort, dateTime, decimal, monthLong, rupiah } from '../core/format.js';
import { app } from '../core/store.js';
import { signer } from '../domain/identity.js';
import { FLAGS } from '../domain/payroll.js';
import { bpjsSheet, exportSheets, payrollSheet, taxSheet, transferSheet } from '../services/exports.js';
import { calculatePeriod, deletePeriod, fillThr, getPeriod, listSlips, periodChecks, setPeriodStatus } from '../services/payroll.js';
import { confirmDialog, formDialog } from '../ui/dialog.js';
import { checkedValues, field, searchBox } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { openPop } from '../ui/popover.js';
import { board, empty, notice, pageHead, paginate, panel, person, pill, stat } from '../ui/parts.js';
import { printPayslips } from '../ui/payslip.js';
import { employeePicker } from '../ui/picker.js';
import { toast, toastError } from '../ui/toast.js';

const STEPS = [['Hitung', 'Gaji semua karyawan dihitung sekaligus'], ['Periksa', 'Bereskan daftar pemeriksaan, ubah komponen bila perlu'], ['Tutup Periode', 'Slip terbit dan terlihat karyawan'], ['Dibayar', 'Setelah transfer bank selesai']];
const sum = (rows, get) => rows.reduce((total, row) => total + (Number(get(row)) || 0), 0);
/** Yang tercatat di riwayat periode */
const ACTS = { open: 'Dibuka', count: 'Dihitung', final: 'Ditutup', paid: 'Ditandai Dibayar', unpaid: 'Status Dibayar Dibatalkan', reopen: 'Dibuka Kembali' };
const hasFlag = (slip, flag) => slip.employee.flags?.includes(flag);
const flagged = (slips, flag) => slips.filter((s) => hasFlag(s, flag));
const isEdited = ({ overrides: o }) => Boolean(o.note) || Object.keys(o.income ?? {}).length + Object.keys(o.deductions ?? {}).length > 0;

export default {
  tables: ['payroll_periods', 'attendance', 'overtime_requests', 'leave_requests', 'attendance_corrections', 'payroll_rules'],

  async load({ params }) {
    const period = await getPeriod(params.id);
    if (!period) return {};
    const [slips, checks] = await Promise.all([listSlips(period.id), period.status === 'draft' ? periodChecks(period.id) : null]);
    return { period, slips, checks };
  },

  view({ period: p, slips, checks }, { state }, parts) {
    if (!p) return empty('Periode Tidak Ditemukan', 'Mungkin sudah dihapus.', { page: true, name: 'payroll', action: html`<a class="btn btn-quiet" href="#/penggajian">Ke Penggajian</a>` });
    const at = { draft: slips.length ? 1 : 0, final: 3, paid: 4 }[p.status];
    return board(html`
      ${pageHead(`Gaji ${monthLong(p.period_month)}`, {
        back: ['#/penggajian', 'Penggajian'],
        note: [`Absensi ${dateRange(p.start_date, p.end_date)}`, p.pay_date && `${p.status === 'paid' ? 'dibayar' : 'rencana gajian'} ${dateShort(p.pay_date)}`].filter(Boolean).join(', '),
        actions: slips.length > 0 && html`<button class="btn btn-quiet" data-do="lain" aria-expanded="false">${icon('more')}Lainnya</button>${mainActions(p, checks)}`,
      })}
      ${!slips.length ? empty('Gaji Belum Dihitung', 'Semua karyawan yang gajinya sudah terisi dihitung sekaligus. Hasilnya masih bisa diubah satu per satu.', { name: 'calc', action: html`<button class="btn" data-do="hitung">${icon('calc')}Hitung Semua</button>` })
        : html`${checks?.stale && html`<div style="margin-bottom:2rem">${notice('Ada absensi, lembur, data karyawan, atau pengaturan yang berubah setelah gaji dihitung. Hitung ulang dulu sebelum menutup periode; nilai yang Anda ubah sendiri tetap dipertahankan.', { tone: 'warn', name: 'warn' })}</div>`}
          <dl class="stats" style="margin-bottom:2.6rem">${stat('Karyawan', slips.length)}${stat('Pendapatan', rupiah(sum(slips, (s) => s.gross)))}${stat('Potongan', rupiah(sum(slips, (s) => s.total_deductions)))}${stat('Gaji Bersih', rupiah(sum(slips, (s) => s.net)))}${stat('BPJS Perusahaan', rupiah(sum(slips, (s) => Object.values(s.employer).reduce((a, b) => a + b, 0))))}</dl>
          <div class="filters">${searchBox({ value: state.q, placeholder: 'Cari Karyawan', input: 'cari' })}${slips.some(isEdited) && html`<button type="button" class="chip" data-do="saring" data-value="edited" aria-pressed="${state.only === 'edited'}">Diubah HR <span class="n">${slips.filter(isEdited).length}</span></button>`}
            ${FLAGS[state.only] && html`<button type="button" class="chip" data-do="saring" data-value="${state.only}" aria-pressed="true">Perlu Diperiksa <span class="n">${flagged(slips, state.only).length}</span></button>`}</div>
          ${parts.list}
`}`, html`
      ${panel('Langkah', html`<ol class="steps">${STEPS.map(([label, note], i) => html`<li class="${i < at ? 'done' : i === at ? 'now' : ''}" ${i === at && html`aria-current="step"`}><i>${i < at ? icon('check', 'icon-sm') : i + 1}</i><span>${label}<small>${note}</small></span></li>`)}</ol>`)}
      ${checks && slips.length > 0 && panel('Pemeriksaan', issues(p, checks, slips))}
      ${p.trail.length > 0 && panel('Riwayat Periode', html`<div class="list">${[...p.trail].reverse().map((t) => html`<div class="row"><span class="row-main"><b>${ACTS[t.act]}</b><small>${signer(t)}</small></span><small class="muted nowrap">${dateTime(t.at)}</small></div>`)}</div>`)}`, 'late');
  },

  parts: {
    list({ period, slips }, { state }) {
      if (!slips?.length) return '';
      const words = (state.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const { rows, bar } = paginate(slips.filter((s) => (!state.only || (state.only === 'edited' ? isEdited(s) : hasFlag(s, state.only))) && words.every((w) => `${s.employee.full_name} ${s.employee.employee_no} ${s.employee.department} ${s.employee.units?.join(' ')}`.toLowerCase().includes(w))), state.page, 40);
      if (!rows.length) return empty('Tidak Ada Yang Cocok', 'Ubah kata pencarian.', { name: 'search' });
      return html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Karyawan</th><th class="roomy-only">Jabatan</th><th class="num">Hadir</th><th class="num">Alfa</th><th class="num">Lembur</th><th class="num">Pendapatan</th><th class="num">Potongan</th><th class="num">Gaji Bersih</th><th><span class="sr-only">Perubahan HR</span></th></tr></thead>
        <tbody>${rows.map((s) => {
          const hours = (s.employee.weekday_hours ?? 0) + (s.employee.holiday_hours ?? 0);
          return html`<tr data-href="#/penggajian/${period.id}/${s.id}"><td>${person(s.employee, { href: `#/penggajian/${period.id}/${s.id}`, note: s.employee.department || s.employee.employee_no })}</td>
            <td class="roomy-only">${s.employee.position || '-'}</td><td class="num desktop-only">${s.attendance.hadir + s.attendance.setengah_hari}</td><td class="num desktop-only">${s.attendance.alfa || '-'}</td><td class="num desktop-only">${hours ? `${decimal(hours)} jam` : '-'}</td>
            <td class="num desktop-only">${rupiah(s.gross)}</td><td class="num desktop-only">${rupiah(s.total_deductions)}</td><td class="num strong">${rupiah(s.net)}</td><td>${isEdited(s) && pill('Diubah', 'tunggu')}</td></tr>`;
        })}</tbody></table></div>${bar}`;
    },
  },

  actions: {
    cari(el, ctx) {
      Object.assign(ctx.state, { q: el.value, page: 1 });
      ctx.part('list');
    },
    saring(el, ctx) {
      const { value } = el.dataset;
      Object.assign(ctx.state, { only: ctx.state.only === value ? null : value, page: 1 });
      ctx.draw();
    },
    halaman(el, ctx) {
      ctx.state.page = +el.dataset.value;
      ctx.part('list');
    },
    async hitung(el, ctx) {
      const n = await calculatePeriod(ctx.data.period);
      toast(`Gaji ${n} karyawan dihitung.`);
      await ctx.reload();
    },
    async tutup(el, ctx) {
      const { period, checks } = ctx.data;
      const left = openIssues(period, checks, ctx.data.slips).length;
      const sure = await confirmDialog({
        title: `Tutup Gaji ${monthLong(period.period_month)}?`,
        body: `Slip langsung terlihat oleh karyawan dan tidak bisa diubah lagi, kecuali periode ini dibuka kembali.${left ? ` Masih ada ${left} hal yang belum beres di daftar pemeriksaan.` : ''}`,
        yes: 'Tutup Periode',
      });
      if (!sure) return;
      await setPeriodStatus(period.id, 'final');
      toast('Periode ditutup. Karyawan sudah bisa melihat slipnya.');
      await ctx.reload();
    },
    async bayar(el, ctx) {
      const { period } = ctx.data;
      const result = await formDialog({ title: 'Tandai Sudah Dibayar', yes: 'Tandai Dibayar', fields: field({ name: 'date', type: 'date', label: 'Tanggal Dibayar', value: period.pay_date ?? today(), required: true }) });
      if (!result) return;
      await setPeriodStatus(period.id, 'paid', result.data.date);
      toast('Periode ditandai sudah dibayar.');
      await ctx.reload();
    },
    transfer: (el, { data }) => exportSheets(`Daftar Transfer Gaji ${monthLong(data.period.period_month)}`, [transferSheet(data.period, data.slips)]),
    lain(el, ctx) {
      const { period: p, slips } = ctx.data;
      const box = openPop(el, html`
        ${p.status === 'draft' && html`<button type="button" data-x="thr">${icon('gift')}Isi THR</button>`}
        <button type="button" data-x="excel">${icon('download')}Unduh Excel</button>
        <button type="button" data-x="cetak">${icon('print')}Cetak Semua Slip</button>
        ${p.status === 'draft' && html`<hr><button type="button" class="danger" data-x="hapus">${icon('trash')}Hapus Periode</button>`}
        ${p.status === 'final' && html`<hr><button type="button" data-x="buka">${icon('unlock')}Buka Kembali</button>`}
        ${p.status === 'paid' && html`<hr><button type="button" data-x="batalBayar">${icon('reset')}Batalkan Status Dibayar</button>`}`);
      box?.addEventListener('click', (event) => {
        const kind = event.target.closest('[data-x]')?.dataset.x;
        if (kind === 'excel') exportSheets(`Payroll ${monthLong(p.period_month)}`, [payrollSheet, transferSheet, bpjsSheet, taxSheet].map((build) => build(p, slips))).catch(toastError);
        else if (kind === 'cetak') printPayslips(slips, p);
        else if (kind) MORE[kind](ctx).catch(toastError);
      });
    },
  },
};

const mainActions = (p, checks) => ({
  draft: () => (checks.stale ? html`<button class="btn" data-do="hitung">${icon('calc')}Hitung Ulang</button>` : html`<button class="btn btn-quiet" data-do="hitung">${icon('calc')}Hitung Ulang</button><button class="btn" data-do="tutup">${icon('lock')}Tutup Periode</button>`),
  final: () => html`<button class="btn btn-quiet" data-do="transfer">${icon('bank')}Daftar Transfer</button><button class="btn" data-do="bayar">${icon('check')}Tandai Dibayar</button>`,
  paid: () => html`<button class="btn btn-quiet" data-do="transfer">${icon('bank')}Daftar Transfer</button>`,
}[p.status]());

function openIssues(p, c, slips) {
  const tax = slips.filter((s) => s.tax.incomplete && s.overrides.deductions?.pph21 == null).length;
  const ended = slips.filter((s) => s.employee.compensation > 0);
  const old = slips.filter((s) => !s.lines.length).length;
  const until = p.end_date < today() ? p.end_date : addDays(today(), -1);
  return [
    [old, `${old} slip masih memakai hitungan versi lama. Tekan Hitung Ulang`],
    [c.pending_requests, `${c.pending_requests} pengajuan pada periode ini belum diputuskan`, '#/persetujuan', 'Buka Persetujuan'],
    [c.missing_days, `${c.missing_days} hari kerja tanpa catatan absensi`, `#/kehadiran/alfa?dari=${p.start_date}&sampai=${until}`, 'Periksa'],
    [c.open_days, `${c.open_days} absen belum punya jam pulang`, `#/kehadiran/rekap?bulan=${p.end_date.slice(0, 7)}`, 'Lihat Rekap'],
    [c.no_salary, `${c.no_salary} karyawan dilewati karena gajinya belum diisi`, '#/karyawan', 'Buka Karyawan'],
    [c.no_bank, `${c.no_bank} karyawan belum punya nomor rekening`, '#/karyawan', 'Buka Karyawan'],
    [tax, `PPh 21 ${tax} karyawan memakai tarif bulanan karena slip tahun ini di aplikasi belum lengkap. Isi hasil hitungan tahunannya di slip`],
    [c.borrowed_leave, `${c.borrowed_leave} karyawan keluar sebelum hak cutinya mulai dan sudah memakai pinjam cuti. Bila perlu, isi potongannya di Potongan Lain pada slipnya`],
    [c.earlier_draft, `${c.earlier_draft} periode sebelumnya di tahun ini masih draf`, '#/penggajian', 'Lihat Periode'],
    ...Object.entries(FLAGS).map(([flag, text]) => {
      const n = flagged(slips, flag).length;
      return [n, `${n} karyawan ${text}`, null, 'Lihat', flag];
    }),
    [ended.length, `Kontrak ${ended.map((s) => `${s.employee.full_name} berakhir, kompensasinya ${rupiah(s.employee.compensation)}`).join('; ')}. Bila belum dibayar, isi di slipnya`],
    [p.end_date >= today(), `Periode baru selesai ${dateShort(p.end_date)}, absensi sesudah hari ini belum ikut dihitung`],
  ].filter(([found]) => found);
}

function issues(p, checks, slips) {
  const list = openIssues(p, checks, slips);
  return html`<ul class="issues">${list.length ? list.map(([, text, href, label, flag]) => html`<li>${icon('alert')}<span>${text}.${href && html` <a class="link" href="${href}">${label}</a>`}${flag && html` <button type="button" class="link" data-do="saring" data-value="${flag}">${label}</button>`}</span></li>`) : html`<li class="ok">${icon('check-circle')}<span>Semua pemeriksaan beres.</span></li>`}</ul>`;
}

const MORE = {
  async thr(ctx) {
    const { period, slips } = ctx.data;
    const year = period.period_month.slice(0, 4);
    const eid = [...app.holidays.values()].find((h) => h.holiday_date.startsWith(year) && h.kind === 'nasional' && /idul fitri/i.test(h.name));
    const people = slips.map((s) => ({ id: s.employee_id, ...s.employee }));
    const result = await formDialog({
      title: 'Isi THR', body: 'Satu bulan gaji pokok dan tunjangan tetap. Yang masa kerjanya belum penuh dihitung prorata, sesuai Pengaturan, Aturan Penggajian.', yes: 'Isi THR', kind: 'wide',
      fields: html`${field({ name: 'date', type: 'date', label: 'Tanggal Hari Raya', value: eid?.holiday_date ?? today(), required: true, help: 'Masa kerja dihitung sampai tanggal ini.' })}
      <div class="field"><span class="label">Karyawan</span>${employeePicker({ name: 'orang', employees: people, selected: people.map((e) => e.id) })}</div>`,
    });
    if (!result) return;
    const ids = new Set(checkedValues(result.form, 'orang'));
    await fillThr(period, ids, result.data.date);
    toast(`THR diisi untuk ${ids.size} karyawan.`);
    await ctx.reload();
  },
  async hapus(ctx) {
    const { period } = ctx.data;
    if (!await confirmDialog({ title: `Hapus Periode ${monthLong(period.period_month)}?`, body: 'Semua slip draf dan perubahan yang Anda buat di dalamnya ikut terhapus. Absensi dan lembur tidak terpengaruh.', yes: 'Hapus Periode', danger: true })) return;
    await deletePeriod(period.id);
    toast('Periode dihapus.');
    ctx.go('/penggajian');
  },
  async buka(ctx) {
    if (!await confirmDialog({ title: 'Buka Kembali Periode Ini?', body: 'Slip disembunyikan lagi dari karyawan sampai periode ditutup ulang.', yes: 'Buka Kembali' })) return;
    await setPeriodStatus(ctx.data.period.id, 'draft');
    toast('Periode dibuka kembali.');
    await ctx.reload();
  },
  async batalBayar(ctx) {
    await setPeriodStatus(ctx.data.period.id, 'final');
    toast('Status dibayar dibatalkan.');
    await ctx.reload();
  },
};
