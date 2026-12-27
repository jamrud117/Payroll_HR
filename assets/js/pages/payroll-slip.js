// Satu slip gaji: HR bisa mengubah komponen apa pun selama periode masih draf

import { $, html, paint } from '../core/dom.js';
import { dayMonth, decimal, monthLong, number, rupiah } from '../core/format.js';
import { DEDUCTIONS, INCOME } from '../domain/payroll.js';
import { calculateRow, getPeriod, listSlips, payrollSource, saveSlip } from '../services/payroll.js';
import { parseMoney, textarea } from '../ui/form.js';
import { help, icon } from '../ui/icon.js';
import { board, empty, pageHead, panel } from '../ui/parts.js';
import { payslipView, printPayslips } from '../ui/payslip.js';
import { toast } from '../ui/toast.js';

const GROUPS = [['income', 'Pendapatan', INCOME], ['deductions', 'Potongan', DEDUCTIONS]];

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
    if (!slip) return empty('Slip Tidak Ditemukan', 'Mungkin periodenya sudah dihapus atau dihitung ulang.', { name: 'slip', action: html`<a class="btn btn-quiet" href="#/penggajian">Ke Penggajian</a>` });
    const e = slip.employee;
    const step = (target, name, label) => html`<a class="icon-btn" ${target ? html`href="#/penggajian/${period.id}/${target.id}"` : html`aria-disabled="true" style="opacity:.35;pointer-events:none"`} aria-label="${label}">${icon(name)}</a>`;
    return board(html`
      ${pageHead(e.full_name, {
        back: [`#/penggajian/${period.id}`, `Gaji ${monthLong(period.period_month)}`],
        note: [e.employee_no, e.position, e.department].filter(Boolean).join(', '),
        actions: html`<div class="stepper">${step(previous, 'left', 'Karyawan Sebelumnya')}<span class="muted" style="padding:0 .6rem;font-size:1.35rem">${position}</span>${step(next, 'right', 'Karyawan Berikutnya')}</div><button class="btn btn-quiet" data-do="cetak">${icon('print')}Cetak Slip</button>`,
      })}
      ${person ? editor(calculateRow(person, overrides).result, overrides) : payslipView(slip, period)}`, html`
      ${person ? html`<div data-basis></div>` : panel('Status Periode', html`<p>${monthLong(period.period_month)} sudah ${period.status === 'paid' ? 'dibayar' : 'ditutup'}, jadi slip ini tidak bisa diubah. Untuk memperbaikinya, buka kembali periodenya lewat menu Lainnya.</p>`, [`#/penggajian/${period.id}`, 'Buka Periode'])}
      ${!person && panel('Ditanggung Perusahaan', employerCost(slip))}`, 'form');
  },

  ready(root, data) {
    if (data.person) refresh(root, data);
  },

  actions: {
    ubah(el, ctx) {
      const { overrides } = ctx.data;
      const [group, key] = el.name.split('.');
      overrides[group][key] = parseMoney(el.value);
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
  <div class="slip-grid">${GROUPS.map(([group, title, components]) => html`<section><h2 style="margin-bottom:1rem">${title}</h2><div class="lines">
    ${components.map((c) => html`<div class="line" data-line="${group}.${c.key}"><label for="${group}-${c.key}">${c.label}${c.note && html`<small>${c.note}</small>`}</label>
      <button type="button" class="icon-btn reset" data-do="kembalikan" data-key="${group}.${c.key}" aria-label="Kembalikan ${c.label} Ke Hitungan Sistem" title="Kembalikan ke hitungan sistem" hidden>${icon('reset', 'icon-sm')}</button>
      <input class="input input-sm input-money" id="${group}-${c.key}" name="${group}.${c.key}" inputmode="${c.signed ? 'text' : 'numeric'}" data-money ${c.signed && 'data-signed'} value="${number(result[group][c.key])}" data-input="ubah" autocomplete="off"></div>`)}
    <div class="line line-total"><span>Total ${title}</span><span data-total="${group}"></span></div></div></section>`)}</div>
  <div style="margin-top:2.4rem;max-width:66rem">${textarea({ name: 'note', label: 'Catatan Di Slip', optional: true, value: overrides.note, maxlength: 300, placeholder: 'Contoh: bonus target Desember', input: 'catatan' })}</div>
  <div class="form-foot"><div class="net grow" style="margin:0"><span>Gaji Bersih</span><b data-net></b></div><button class="btn">Simpan Slip</button></div>
</form>`;

const EMPLOYER = { health: 'BPJS Kesehatan', jht: 'JHT', jp: 'Jaminan Pensiun', jkk: 'JKK', jkm: 'JKM' };

/** Iuran yang dibayar perusahaan, tidak tampil di slip karyawan */
function employerCost({ employer, gross }) {
  const total = Object.values(employer).reduce((a, b) => a + b, 0);
  const line = (label, value) => html`<div class="row"><span class="row-main">${label}</span><b>${rupiah(value)}</b></div>`;
  return html`<div class="list">${Object.entries(EMPLOYER).map(([key, label]) => line(label, employer[key]))}${line('Jumlah Iuran', total)}${line('Biaya Karyawan Bulan Ini', +gross + total)}</div>`;
}

/** Hitung ulang dan perbarui angka di layar tanpa menggambar ulang form yang sedang diketik */
function refresh(root, data, typing) {
  const { person, overrides } = data;
  const { result } = calculateRow(person, overrides);
  for (const [group, , components] of GROUPS) {
    for (const { key } of components) {
      const line = $(`[data-line="${group}.${key}"]`, root);
      const input = $('input', line);
      // Nilai yang sama dengan hitungan sistem bukan perubahan
      const edited = overrides[group][key] != null && overrides[group][key] !== result.auto[group][key];
      if (!edited && input !== typing) delete overrides[group][key];
      line.classList.toggle('is-edited', edited);
      $('.reset', line).hidden = !edited;
      if (input !== typing) input.value = number(result[group][key]);
    }
    $(`[data-total="${group}"]`, root).textContent = rupiah(group === 'income' ? result.gross : result.totalDeductions);
  }
  $('[data-net]', root).textContent = rupiah(result.net);
  paint($('[data-basis]', root), basis(person, result));
}

function basis({ employee, summary: s, overtime, ytd }, result) {
  const t = result.tax;
  const line = (label, value) => html`<div class="row"><span class="row-main">${label}</span><b class="nowrap">${value}</b></div>`;
  return html`
    ${panel('Kehadiran', html`<div class="list">${line('Hari Kerja', `${s.workdays} dari ${s.period_workdays} hari`)}${line('Hadir', `${s.hadir + s.setengah_hari} hari`)}${line('Izin, Sakit, Cuti', `${s.izin + s.sakit + s.cuti + s.cuti_khusus + s.cuti_pengganti} hari`)}
      ${line('Alfa', `${s.alfa} hari`)}${line('Telat', `${s.late_count} kali, ${s.late_minutes} mnt`)}</div>`)}
    ${panel('Lembur', html`<div class="list">${line('Upah Sejam', rupiah(result.overtime.hourly))}${overtime.map((r) => line(`${dayMonth(r.work_date)}${r.day_type === 'holiday' ? ', hari libur' : ''}`, `${decimal(r.hours)} jam`))}</div>${!overtime.length && html`<p style="margin-top:.9rem">Tidak ada lembur yang dibayar di periode ini.</p>`}`)}
    ${panel('Pajak', html`<p>Status PTKP <b>${employee.details.ptkp_status}</b>.</p><p>${taxText(t, ytd)} ${t.method !== 'manual' && help('Penghasilan bruto pajak = seluruh pendapatan kena pajak, dikurangi potongan alfa dan telat, ditambah BPJS Kesehatan, JKK, dan JKM yang dibayar perusahaan.')}</p>`)}
    ${result.notes && panel('Catatan Sistem', html`<p>${result.notes}.</p>`)}`;
}

function taxText(t, ytd) {
  if (t.method === 'ter') return `PPh 21: penghasilan bruto ${rupiah(t.gross)} dengan tarif efektif kategori ${t.category} sebesar ${decimal(t.rate)}% menjadi ${rupiah(t.tax)}.${t.incomplete ? ` Bulan ini seharusnya dihitung setahun penuh, tetapi baru ada ${ytd.months + 1} slip tahun ini di aplikasi. Isi PPh 21 dengan hasil hitungan tahunan Anda.` : ''}`;
  if (t.method === 'tahunan') return `PPh 21 masa pajak terakhir: bruto ${t.months} bulan ${rupiah(t.gross)}, dikurangi biaya jabatan ${rupiah(t.occupational)}, iuran pensiun ${rupiah(t.pension)}, dan PTKP ${rupiah(t.ptkp)}. Pajak setahun ${rupiah(t.annual)}, sudah dipotong ${rupiah(ytd.withheld)}, jadi bulan ini ${rupiah(t.tax)}${t.tax < 0 ? ' (dikembalikan ke karyawan)' : ''}.`;
  return 'PPh 21 diisi manual. Perhitungan otomatis bisa dinyalakan di Pengaturan, Penggajian.';
}
