import { html } from '../core/dom.js';
import { thisMonth } from '../core/clock.js';
import { clockText, dayMonth, decimal, monthLong, rupiah } from '../core/format.js';
import { app, isAdmin } from '../core/store.js';
import { exportOvertime } from '../services/exports.js';
import { monthlyOvertime } from '../services/payroll.js';
import { icon, help } from '../ui/icon.js';
import { empty, monthStepper, pageHead, person, requestPill, stat } from '../ui/parts.js';

const RULES = {
  flat: 'Hari kerja: jam pertama 1,5 kali upah sejam, jam berikutnya 2 kali. Hari libur: semua jam 2 kali.',
  tiered: 'Hari kerja: jam pertama 1,5 kali upah sejam, jam berikutnya 2 kali. Hari libur: 8 jam pertama 2 kali, jam ke-9 3 kali, jam ke-10 dan seterusnya 4 kali.',
};

export default {
  tables: ['overtime_requests'],

  load: ({ query }) => monthlyOvertime(query.bulan || thisMonth()),

  view({ month, rows, meal }) {
    const approved = rows.filter((r) => r.status === 'approved');
    const sum = (type) => approved.filter((r) => r.day_type === type).reduce((t, r) => t + (r.value ?? 0), 0);
    const policy = app.settings.payroll_policy;
    return html`
      ${pageHead('Lembur', { actions: isAdmin() && html`${rows.length > 0 && html`<button class="btn btn-quiet" data-do="unduh">${icon('download')}Unduh Excel</button>`}<a class="btn" href="#/pengajuan/baru/lembur">${icon('plus')}Catat Lembur</a>` })}
      <div class="filters">${monthStepper(month)}</div>
      <dl class="stats" style="margin:22px 0 26px">
        ${stat('Jam Disetujui', decimal(approved.reduce((t, r) => t + +r.hours, 0)), { unit: 'jam' })}
        ${stat('Pengajuan', rows.length, { unit: `${rows.filter((r) => r.status === 'pending').length} menunggu` })}
        ${isAdmin() && html`${stat('Hari Kerja', rupiah(sum('weekday')))}${stat('Hari Libur', rupiah(sum('holiday')))}${stat(html`Uang Makan ${help(`${rupiah(policy.overtime_meal_amount)} untuk setiap ${policy.overtime_meal_hours} jam, dihitung dari total jam lembur tiap karyawan dalam sebulan.`)}`, rupiah(meal))}`}
      </dl>
      ${rows.length ? html`<div class="table-wrap"><table class="table table-cards"><thead><tr><th>Karyawan</th><th>Tanggal</th><th>Jam</th><th>Jenis Hari</th>${isAdmin() && html`<th class="num"><span style="display:inline-flex;gap:6px;align-items:center">Nilai ${help(RULES[policy.overtime_holiday])}</span></th>`}<th>Status</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr data-href="${r.link}"><td>${person(r.employee, { note: r.department || r.employee.employee_no })}</td>
          <td class="nowrap"><a href="${r.link}" style="text-decoration:none">${dayMonth(r.work_date)}</a><small>${clockText(r.start_time)} - ${clockText(r.end_time)}<span class="phone-only">, ${decimal(r.hours)} jam</span></small></td><td class="desktop-only">${decimal(r.hours)}</td>
          <td class="desktop-only">${r.day_type === 'holiday' ? 'Hari Libur' : 'Hari Kerja'}</td>${isAdmin() && html`<td class="num">${r.value ? rupiah(r.value) : '-'}</td>`}<td class="up">${requestPill(r.status)}</td></tr>`)}</tbody></table></div>`
        : empty('Belum Ada Lembur', `Pengajuan lembur ${monthLong(month)} akan muncul di sini.`, { name: 'overtime' })}`;
  },

  actions: {
    bulan: (el, ctx) => (el.dataset.value ?? el.value) && ctx.setQuery({ bulan: el.dataset.value ?? el.value }),
    unduh: (el, ctx) => exportOvertime(ctx.data),
  },
};
