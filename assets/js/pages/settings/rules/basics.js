// Bagian aturan yang isinya angka dan pilihan sederhana

import { html } from '../../../core/dom.js';
import { field, section, textarea } from '../../../ui/form.js';
import { help } from '../../../ui/icon.js';
import { choiceRule, moneyRule, numberRule, switchRule, tiersRule } from './inputs.js';

const percent = (rules, path, label, rest) => numberRule(rules, path, label, { unit: '%', max: 100, ...rest });

export const overtime = (r) => html`<div class="form-cols"><div>
  ${section('Upah Sejam', 'Dasar semua perhitungan lembur.', html`<div class="grid">
    ${choiceRule(r, 'overtime.base', 'Dasar Upah', [['fixed', 'Gaji Pokok Dan Tunjangan Tetap'], ['basic', 'Gaji Pokok Saja']], { help: 'Tunjangan mana yang tetap ditentukan di bagian Komponen.' })}
    ${numberRule(r, 'overtime.divisor', 'Dibagi', { unit: 'jam', min: 1, max: 744 })}
    ${percent(r, 'overtime.floor', 'Paling Sedikit Dari Seluruh Upah', { help: 'Bila gaji pokok dan tunjangan tetap kurang dari bagian ini, dasar lemburnya dinaikkan. Isi 0 untuk tidak memakainya.' })}
    ${choiceRule(r, 'overtime.step', 'Pembulatan Jam', [[0, 'Persis Sesuai Jam'], [15, 'Ke Bawah Per 15 Menit'], [30, 'Ke Bawah Per 30 Menit'], [60, 'Ke Bawah Per 1 Jam']])}</div>`)}
  ${section('Batas Dan Uang Makan', '', html`<div class="grid">
    ${numberRule(r, 'overtime.max_day', 'Paling Lama Sehari', { unit: 'jam', max: 24, help: 'Berlaku untuk lembur di hari kerja. Lembur hari libur tidak dibatasi.' })}
    ${numberRule(r, 'overtime.max_week', 'Paling Lama Seminggu', { unit: 'jam', max: 168 })}
    ${choiceRule(r, 'overtime.limit', 'Bila Melewati Batas', [['warn', 'Ingatkan Yang Menyetujui'], ['block', 'Tolak Pengajuannya'], ['off', 'Jangan Dibatasi']])}<div class="c-6"></div>
    ${moneyRule(r, 'overtime.meal_amount', 'Uang Makan Lembur')}
    ${numberRule(r, 'overtime.meal_hours', 'Dibayar Setiap', { unit: 'jam lembur', max: 24, help: 'Dihitung dari jumlah jam lembur sebulan, dibulatkan ke bawah. Contoh: 5 jam dengan kelipatan 2 jam dibayar 2 kali. Isi 0 untuk meniadakannya.' })}</div>`)}
  </div><div>${section('Pengali', 'Kelipatan upah sejam untuk setiap jenjang jam.', html`<div class="stack">
    ${tiersRule(r, 'overtime.workday', 'Hari Kerja')}
    ${tiersRule(r, 'overtime.holiday5', 'Hari Libur, 5 Hari Kerja Seminggu')}
    ${tiersRule(r, 'overtime.holiday6', 'Hari Libur, 6 Hari Kerja Seminggu')}
    ${tiersRule(r, 'overtime.holiday6_short', 'Libur Resmi Di Hari Kerja Terpendek', help('Hanya untuk 6 hari kerja seminggu, misalnya libur nasional yang jatuh di hari Sabtu yang jam kerjanya lebih pendek.'))}</div>`)}</div></div>`;

const DIVISORS = [[0, 'Otomatis, 21 Atau 25 Hari'], [21, '21 Hari'], [22, '22 Hari'], [25, '25 Hari'], [26, '26 Hari'], [30, '30 Hari']];

export const attendance = (r) => html`<div class="form-cols">
  ${section('Alfa Dan Izin Tidak Dibayar', 'Cuti yang memotong gaji diatur per jenisnya di Cuti Dan Izin.', html`${switchRule(r, 'attendance.absence', 'Potong Gaji Sesuai Jumlah Hari')}
    <div class="grid" style="margin-top:1.8rem">${choiceRule(r, 'attendance.divisor', 'Pembagi Upah Sehari', DIVISORS, { help: 'Upah sehari = gaji pokok dan tunjangan tetap dibagi angka ini. Otomatis memakai 21 untuk 5 hari kerja dan 25 untuk 6 hari kerja.' })}</div>`)}
  ${section('Telat', 'Telat juga bisa menggugurkan premi kehadiran. Aturnya di komponen Attendance.', html`<div class="grid">
    ${choiceRule(r, 'attendance.late', 'Potongan Telat', [['none', 'Tidak Ada'], ['per_minute', 'Per Menit'], ['per_event', 'Per Kejadian']])}
    ${r.attendance.late !== 'none' && moneyRule(r, 'attendance.late_amount', r.attendance.late === 'per_minute' ? 'Potongan Semenit' : 'Potongan Sekali Telat')}</div>`)}</div>`;

const RISK = [[0.24, '0,24%, Sangat Rendah'], [0.54, '0,54%, Rendah'], [0.89, '0,89%, Sedang'], [1.27, '1,27%, Tinggi'], [1.74, '1,74%, Sangat Tinggi']];

export const bpjs = (r) => html`<div class="form-cols"><div>
  ${section('BPJS Kesehatan', 'Dihitung dari gaji pokok dan tunjangan tetap.', html`<div class="grid">
    ${percent(r, 'bpjs.health', 'Dipotong Dari Karyawan')}${percent(r, 'bpjs.health_company', 'Dibayar Perusahaan')}
    ${moneyRule(r, 'bpjs.health_cap', 'Batas Upah')}</div>
    ${switchRule(r, 'bpjs.health_floor', 'Paling Sedikit Dari Upah Minimum', 'Karyawan yang upah tetapnya di bawah upah minimum tetap dihitung dari upah minimum.')}`)}
  </div><div>${section('BPJS Ketenagakerjaan', 'Dihitung dari gaji pokok dan tunjangan tetap.', html`<div class="grid">
    ${percent(r, 'bpjs.jht', 'Jaminan Hari Tua, Karyawan')}${percent(r, 'bpjs.jht_company', 'Jaminan Hari Tua, Perusahaan')}
    ${percent(r, 'bpjs.jp', 'Jaminan Pensiun, Karyawan')}${percent(r, 'bpjs.jp_company', 'Jaminan Pensiun, Perusahaan')}
    ${moneyRule(r, 'bpjs.jp_cap', 'Batas Upah Jaminan Pensiun', { help: 'Berubah setiap bulan Maret. Saat pengumumannya keluar, buat aturan baru mulai Maret lalu ganti angka ini.' })}<div class="c-6"></div>
    ${choiceRule(r, 'bpjs.jkk_company', 'Kecelakaan Kerja, Perusahaan', RISK, { range: 'Menurut tingkat risiko usaha', help: 'Samakan dengan yang tertera di tagihan BPJS Ketenagakerjaan perusahaan.' })}${percent(r, 'bpjs.jkm_company', 'Kematian, Perusahaan')}</div>`)}</div></div>`;

export const wage = (r) => html`<div class="form-cols">
  ${section('Upah Minimum', 'Dipakai untuk mengingatkan, dan sebagai dasar paling sedikit BPJS Kesehatan.', html`<div class="grid">
    ${moneyRule(r, 'wage.minimum', 'Upah Minimum Sebulan', { help: 'Berganti setiap Januari. Isi 0 untuk tidak memeriksanya.' })}
    <div class="c-6">${field({ name: 'wage.label', label: 'Sebutan', value: r.wage.label, maxlength: 60, input: 'isi' })}</div>
    ${percent(r, 'wage.basic_share', 'Bagian Gaji Pokok Paling Sedikit', { help: 'Dari gaji pokok ditambah tunjangan tetap. Yang kurang ditandai di pemeriksaan gaji.' })}
    ${percent(r, 'wage.deduction_cap', 'Potongan Paling Banyak', { help: 'Dari seluruh pendapatan bulan itu. Yang melewatinya ditandai di pemeriksaan gaji.' })}</div>`)}
  ${section('Tunjangan Hari Raya', 'Diisi dari Penggajian, Lainnya, Isi THR. Besarnya gaji pokok dan tunjangan tetap.', html`<div class="grid">
    ${numberRule(r, 'thr.from_months', 'Berhak Setelah', { unit: 'bulan bekerja', max: 60 })}
    ${numberRule(r, 'thr.full_months', 'Penuh Setelah', { unit: 'bulan bekerja', min: 1, max: 60, help: 'Sebelum itu dihitung prorata: masa kerja dibagi angka ini.' })}</div>`)}</div>`;

const CUTOFF = [[0, 'Akhir Bulan'], ...Array.from({ length: 28 }, (_, i) => [i + 1, `Tanggal ${i + 1}`])];

export const period = (r) => html`<div class="form-cols">
  ${section('Periode', '', html`<div class="grid">${choiceRule(r, 'cutoff_day', 'Tutup Buku Absensi', CUTOFF, { help: 'Akhir bulan: gaji Januari memakai absensi 1 sampai 31 Januari. Tanggal 25: gaji Januari memakai absensi 26 Desember sampai 25 Januari. Berlaku untuk periode yang dibuka sesudahnya.' })}</div>`)}
  ${section('Tampilan Slip', 'Berlaku untuk slip yang dihitung sesudah disimpan.', html`
    ${switchRule(r, 'slip.calendar', 'Kalender Kehadiran Dan Lembur')}
    ${switchRule(r, 'slip.employer', 'Iuran Yang Dibayar Perusahaan')}
    <div style="margin-top:1.8rem">${textarea({ name: 'slip.note', label: 'Kalimat Di Kaki Slip', value: r.slip.note, optional: true, maxlength: 240, rows: 2, input: 'isi', placeholder: 'Contoh: Pertanyaan tentang gaji bisa disampaikan ke HR paling lambat tanggal 10.' })}</div>`)}</div>`;
