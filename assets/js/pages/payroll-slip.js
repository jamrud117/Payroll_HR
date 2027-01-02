// Satu slip gaji: HR bisa mengubah komponen apa pun selama periode masih draf

import { $, html, paint } from '../core/dom.js';
import { dayMonth, decimal, monthLong, number, rupiah } from '../core/format.js';
import { patternLabel } from '../domain/overtime.js';
import { FLAGS } from '../domain/payroll.js';
import { calculateRow, getPeriod, listSlips, payrollSource, saveSlip } from '../services/payroll.js';
import { parseMoney, textarea } from '../ui/form.js';
import { icon } from '../ui/icon.js';
import { board, empty, notice, pageHead, panel } from '../ui/parts.js';
import { employerParts, payslipView, printPayslips } from '../ui/payslip.js';
import { toast } from '../ui/toast.js';
import { stamps } from '../ui/trail.js';

const GROUPS = [['income', 'income', 'Pendapatan'], ['deduction', 'deductions', 'Potongan']];

export default {
  async load({ params }) {
    const period = await getPeriod(params.id);
    const slips = period ? await listSlips(period.id) : [];
    const at = slips.findIndex((s) => s.id === params.slip);
    const slip = slips[at];
    if (!slip) return {};
    const person = period.status === 'draft' ? (await payrollSource(period)).find((p) => p.employee.id === slip.employee_id) : null;
    const overrides = { income: { ...slip.overrides.income }, deductions: { ...slip.overrides.deductions }, note: slip.overrides.note ?? '' };
    return { period, slip, person, overrides, previous: slips[at - 1], next: slips[at + 1], position: `${at + 1} dari ${slips.length}` };
  },

  view(data) {
    const { period, slip, person, overrides, previous, next, position } = data;
    if (!slip) return empty('Slip Tidak Ditemukan', 'Mungkin periodenya sudah dihapus atau dihitung ulang.', { page: true, name: 'slip', action: html`<a class="btn btn-quiet" href="#/penggajian">Ke Penggajian</a>` });
    const e = slip.employee;
    const step = (target, name, label) => html`<a class="icon-btn" ${target ? html`href="#/penggajian/${period.id}/${target.id}"` : html`aria-disabled="true" style="opacity:.35;pointer-events:none"`} aria-label="${label}">${icon(name)}</a>`;
    return board(html`
      ${pageHead(e.full_name, {
        back: [`#/penggajian/${period.id}`, `Gaji ${monthLong(period.period_month)}`],
        note: [e.employee_no, e.position, e.department].filter(Boolean).join(', '),
        actions: html`<div class="stepper">${step(previous, 'left', 'Karyawan Sebelumnya')}<span class="muted" style="padding:0 .6rem;font-size:1.35rem">${position}</span>${step(next, 'right', 'Karyawan Berikutnya')}</div><button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak Slip</button>`,
      })}
      ${person ? editor(calculateRow(person, overrides).result, overrides) : html`${!slip.lines.length && html`<div style="margin-bottom:2rem;max-width:90rem">${notice('Slip ini dihitung dengan versi lama, jadi sebagian angkanya masih nilai acuan. Buka kembali periodenya lewat menu Lainnya, tekan Hitung Ulang, lalu tutup lagi.', { tone: 'warn', name: 'warn' })}</div>`}${payslipView(slip, period)}`}`, html`
      ${person ? html`<div data-basis></div>` : panel('Status Periode', html`<p>${monthLong(period.period_month)} sudah ${period.status === 'paid' ? 'dibayar' : 'ditutup'}, jadi slip ini tidak bisa diubah. Untuk memperbaikinya, buka kembali periodenya lewat menu Lainnya.</p>`, [`#/penggajian/${period.id}`, 'Buka Periode'])}
      ${!person && panel('Biaya Perusahaan', employerCost(slip))}
      ${(slip.made_by || slip.changed_by) && panel('Dibuat Oleh', stamps(slip, { made: 'Dihitung' }))}`, 'form');
  },

  ready(root, data) {
    if (data.person) refresh(root, data);
  },

  actions: {
    ubah(el, ctx) {
      const [group, key] = el.name.split('.');
      ctx.data.overrides[group][key] = parseMoney(el.value);
      refresh(ctx.root, ctx.data, el);
    },
    catatan(el, ctx) {
      ctx.data.overrides.note = el.value.trim();
    },
    kembalikan(el, ctx) {
      const [group, key] = el.dataset.key.split('.');
      delete ctx.data.overrides[group][key];
      refresh(ctx.root, ctx.data);
    },
    async simpan(form, ctx) {
      const { period, person, overrides } = ctx.data;
      await saveSlip(period.id, calculateRow(person, overrides).row);
      toast(`Slip ${person.employee.full_name} disimpan.`);
      await ctx.reload();
    },
    cetak: (el, { data }) => printPayslips([data.person ? preview(data) : data.slip], data.period),
  },
};

/** Slip dari isian yang sedang tampil, belum tentu sudah disimpan */
function preview({ person, overrides }) {
  const { result, row } = calculateRow(person, overrides);
  return { ...row, gross: result.gross, total_deductions: result.totalDeductions, net: result.net };
}

const editor = (result, overrides) => html`<form data-do="simpan" novalidate>
  <div class="slip-grid">${GROUPS.map(([group, store, title]) => html`<section><h2 style="margin-bottom:1rem">${title}</h2><div class="lines">
    ${result.lines.filter((l) => l.group === group).map((l) => html`<div class="line" data-line="${l.key}"><label for="isi-${l.key}">${l.label}<small data-note></small></label>
      <button type="button" class="icon-btn reset" data-do="kembalikan" data-key="${store}.${l.key}" aria-label="Kembalikan ${l.label} Ke Hitungan Sistem" title="Kembalikan ke hitungan sistem" hidden>${icon('reset', 'icon-sm')}</button>
      <input class="input input-sm input-money" id="isi-${l.key}" name="${store}.${l.key}" inputmode="text" data-money data-signed value="${number(l.amount)}" data-input="ubah" autocomplete="off"></div>`)}
    <div class="line line-total"><span>Total ${title}</span><span data-total="${group}"></span></div></div></section>`)}</div>
  <div style="margin-top:2.4rem;max-width:66rem">${textarea({ name: 'note', label: 'Catatan Di Slip', optional: true, value: overrides.note, maxlength: 300, placeholder: 'Contoh: bonus target Desember', input: 'catatan' })}</div>
  <div class="form-foot"><div class="net grow" style="margin:0"><span>Gaji Bersih</span><b data-net></b></div><button class="btn">Simpan Slip</button></div>
</form>`;

const row = (label, value) => html`<div class="row"><span class="row-main">${label}</span><b class="nowrap">${value}</b></div>`;

function employerCost({ employer, gross }) {
  const parts = employerParts(employer);
  const total = parts.reduce((t, [, n]) => t + n, 0);
  return html`<div class="list">${parts.map(([label, n]) => row(label, rupiah(n)))}${row('Jumlah Iuran', rupiah(total))}${row('Biaya Karyawan Bulan Ini', rupiah(+gross + total))}</div>`;
}

/** Hitung ulang dan perbarui angka di layar tanpa menggambar ulang form yang sedang diketik */
function refresh(root, data, typing) {
  const { person, overrides } = data;
  const { result } = calculateRow(person, overrides);
  for (const [group, store] of GROUPS) {
    for (const l of result.lines.filter((x) => x.group === group)) {
      const line = $(`[data-line="${l.key}"]`, root);
      const input = $('input', line);
      // Nilai yang sama dengan hitungan sistem bukan perubahan
      const edited = overrides[store][l.key] != null && overrides[store][l.key] !== l.auto;
      if (!edited && input !== typing) delete overrides[store][l.key];
      line.classList.toggle('is-edited', edited);
      $('.reset', line).hidden = !edited;
      $('[data-note]', line).textContent = edited ? `Hitungan sistem ${rupiah(l.auto)}` : l.amount && l.basis ? l.basis : l.note;
      if (input !== typing) input.value = number(l.amount);
    }
  }
  $('[data-total="income"]', root).textContent = rupiah(result.gross);
  $('[data-total="deduction"]', root).textContent = rupiah(result.totalDeductions);
  $('[data-net]', root).textContent = rupiah(result.net);
  paint($('[data-basis]', root), basis(person, result));
}

function basis({ employee, rules, summary: s, overtime, ytd }, result) {
  const days = (n) => `${decimal(n)} hari`;
  return html`
    ${result.flags.length > 0 && panel('Perlu Diperiksa', html`<ul class="issues">${result.flags.map((flag) => html`<li>${icon('alert')}<span>Karyawan ini ${FLAGS[flag]}.</span></li>`)}</ul>`, ['#/pengaturan/penggajian', 'Aturan'])}
    ${panel('Kehadiran', html`<div class="list">${row('Hari Kerja', `${s.workdays} dari ${days(s.period_workdays)}`)}${row('Hadir', days(s.hadir + s.setengah_hari))}${row('Izin, Sakit, Cuti', days(s.izin + s.sakit + s.cuti + s.cuti_khusus + s.cuti_pengganti))}
      ${row('Alfa', days(s.alfa))}${s.unpaid_off > 0 && row('Libur Tidak Dibayar', days(s.unpaid_off))}${row('Telat', `${s.late_count} kali, ${s.late_minutes} mnt`)}</div>`)}
    ${panel('Lembur', html`<div class="list">${row('Upah Sejam', rupiah(result.overtime.hourly))}${overtime.map((r) => row(`${dayMonth(r.work_date)}, ${patternLabel(r.pattern)}`, `${decimal(r.hours)} jam`))}</div>
      <p style="margin-top:.9rem">${overtime.length ? `Upah sejam = upah tetap ${rupiah(result.wage.fixed)} dibagi ${decimal(rules.overtime.divisor)}, atau ${decimal(rules.overtime.floor)}% seluruh upah bila hasilnya lebih besar.` : 'Tidak ada lembur yang dibayar di periode ini.'}</p>`)}
    ${panel('Pajak', html`<p>${result.tax.policy}, status <b>${employee.details.ptkp_status}</b>.</p><p>${taxText(result.tax, ytd)}</p>`)}
    ${result.notes && panel('Catatan Sistem', html`<p>${result.notes}.</p>`)}`;
}

function taxText(t, ytd) {
  if (t.method === 'ter') return `Penghasilan bruto ${rupiah(t.gross)} dengan tarif efektif kategori ${t.category} sebesar ${decimal(t.rate)}% menjadi ${rupiah(t.tax)}.${t.incomplete ? ` Bulan ini seharusnya dihitung setahun penuh, tetapi baru ada ${ytd.months + 1} slip tahun ini di aplikasi. Isi PPh 21 dengan hasil hitungan tahunan Anda.` : ''}`;
  if (t.method === 'tahunan') return `Bruto ${t.months} bulan ${rupiah(t.gross)}, dikurangi biaya jabatan ${rupiah(t.occupational)}, iuran pensiun ${rupiah(t.pension)}, dan PTKP ${rupiah(t.ptkp)}. Pajak setahun ${rupiah(t.annual)}, sudah dipotong ${rupiah(ytd.withheld)}, jadi bulan ini ${rupiah(t.tax)}${t.tax < 0 ? ' (dikembalikan ke karyawan)' : ''}.`;
  return 'PPh 21 diisi sendiri di slip. Hitungan otomatisnya bisa dinyalakan di Pengaturan, Aturan Penggajian.';
}
