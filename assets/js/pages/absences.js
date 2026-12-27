import { $, html } from '../core/dom.js';
import { thisMonth, today } from '../core/clock.js';
import { addDays, monthEnd, monthStart } from '../core/date.js';
import { dayMonth } from '../core/format.js';
import { app } from '../core/store.js';
import { markAbsent, missingAttendance } from '../services/attendance.js';
import { listEmployees } from '../services/employees.js';
import { checkedValues } from '../ui/form.js';
import { confirmDialog } from '../ui/dialog.js';
import { board, empty, notice, pageHead, panel, person } from '../ui/parts.js';
import { pick } from '../ui/pick.js';
import { toast } from '../ui/toast.js';

export default {
  async load({ query }) {
    const month = query.bulan || thisMonth();
    const yesterday = addDays(today(), -1);
    const from = query.dari || monthStart(month);
    const to = query.sampai || (monthEnd(month) < yesterday ? monthEnd(month) : yesterday);
    const [employees, missing] = await Promise.all([listEmployees({ activeOnly: false }), from <= to ? missingAttendance(from, to) : []]);
    const byId = new Map(employees.map((e) => [e.id, e]));
    return { from, to, rows: missing.map((m) => ({ ...byId.get(m.employee_id), dates: m.dates })).filter((r) => r.id).sort((a, b) => a.full_name.localeCompare(b.full_name)) };
  },

  view({ from, to, rows }) {
    return board(html`
      ${pageHead('Tandai Alfa', { back: ['#/kehadiran', 'Kehadiran'], note: 'Hari kerja yang tidak punya absen maupun pengajuan.' })}
      <div class="filters">
        ${pick('date', from, html`<input class="input input-sm" type="date" value="${from}" max="${to}" data-change="rentang" name="dari" aria-label="Dari Tanggal">`)}<span class="muted">sampai</span>
        ${pick('date', to, html`<input class="input input-sm" type="date" value="${to}" max="${addDays(today(), -1)}" data-change="rentang" name="sampai" aria-label="Sampai Tanggal">`)}
      </div>
      ${rows.length ? html`
        <form data-do="tandai" data-change="hitung"><div class="list">${rows.map((r) => html`<label class="row check" style="align-items:center"><input type="checkbox" name="orang" value="${r.id}" data-days="${r.dates.length}" checked style="margin:0">
          <span class="row-main">${person(r, { note: r.dates.map(dayMonth).join('; ') })}</span><b class="nowrap">${r.dates.length} hari</b></label>`)}</div>
          <div class="form-foot"><span class="grow muted" data-total></span><button class="btn">Tandai Alfa</button></div></form>`
        : empty('Semua Hari Kerja Sudah Ada Catatannya', 'Tidak ada yang perlu ditandai pada rentang tanggal ini.', { name: 'check-circle' })}`, html`
      ${panel('Periksa Dulu', html`${notice('Hapus centang karyawan yang absennya memang belum lengkap, misalnya yang baru mulai memakai aplikasi.', { tone: 'warn', name: 'warn' })}
        <ul class="tips" style="margin-top:1.4rem"><li>Alfa memotong gaji dan menggugurkan premi kehadiran sesuai aturan penggajian.</li><li>Tanggal dengan pengajuan yang masih menunggu tidak ikut ditampilkan.</li><li>Yang salah tandai bisa diubah lagi lewat <a class="link" href="#/kehadiran/catat">Catat Kehadiran</a>.</li></ul>`)}
      ${panel('Penandaan Otomatis', html`<p>${app.settings.auto_mark_absent ? 'Menyala. Setiap malam, karyawan yang akunnya aktif dan tidak punya catatan pada hari kerja itu ditandai alfa.' : 'Mati. Alfa hanya tercatat bila Anda menandainya di sini.'} <a class="link" href="#/pengaturan/jam-kerja">Atur Di Jam Kerja</a></p>`)}`, 'form');
  },

  ready: (root) => count(root),

  actions: {
    rentang: (el, ctx) => el.value && ctx.setQuery({ dari: ctx.data.from, sampai: ctx.data.to, [el.name]: el.value }),
    hitung: (el, ctx) => count(ctx.root),
    async tandai(form, ctx) {
      const ids = checkedValues(form, 'orang');
      const days = count(ctx.root);
      if (!ids.length) {
        toast('Belum ada karyawan yang dipilih.', { error: true });
        return;
      }
      if (!await confirmDialog({ title: `Tandai ${days} Hari Sebagai Alfa?`, body: `Untuk ${ids.length} karyawan. Catatan ini bisa diubah lagi lewat Catat Kehadiran.`, yes: 'Tandai Alfa' })) return;
      const n = await markAbsent(ctx.data.from, ctx.data.to, ids);
      toast(`${n} hari ditandai alfa.`);
      await ctx.reload();
    },
  },
};

function count(root) {
  const boxes = [...root.querySelectorAll('input[name="orang"]:checked')];
  const days = boxes.reduce((total, box) => total + Number(box.dataset.days), 0);
  const label = $('[data-total]', root);
  if (label) label.textContent = `${boxes.length} karyawan, ${days} hari`;
  return days;
}
