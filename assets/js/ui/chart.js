// Grafik batang bertumpuk per hari, dengan keterangan saat disentuh atau difokus

import { $$, html, paint } from '../core/dom.js';

/**
 * @param rows   [{ label, title, values: [n, n, ...] }]
 * @param series [{ label, tone }], tone = warna yang sama dengan titik status
 */
export function stackedBars(rows, series) {
  const peak = Math.max(1, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
  const step = niceStep(peak / 3);
  const top = Math.ceil(peak / step) * step;
  const lines = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  return html`<div class="chart" style="--top:${top}" data-chart='${JSON.stringify({ rows, series })}'>
    ${lines.map((v) => html`<span class="chart-line" style="--v:${v}" aria-hidden="true">${v}</span>`)}
    <div class="chart-bars">${rows.map((row, i) => html`<div class="chart-band" data-bar="${i}" tabindex="0" role="img" aria-label="${row.title}: ${series.map((s, n) => `${s.label} ${row.values[n]}`).join(', ')}">${row.values.map((n, s) => n > 0 && html`<i class="dot ${series[s].tone}" style="--n:${n}"></i>`)}<span>${row.label}</span></div>`)}</div>
  </div>`;
}

function niceStep(raw) {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  return Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw));
}

function show(target) {
  const chart = target.closest('.chart');
  const { rows, series } = JSON.parse(chart.dataset.chart);
  const row = rows[target.dataset.bar];
  hide(chart);
  const tip = document.createElement('div');
  tip.className = 'tip';
  paint(tip, html`<b>${row.title}</b>${series.map((s, i) => html`<span>${s.label} <strong>${row.values[i]}</strong></span>`)}`);
  chart.append(tip);
  const a = target.getBoundingClientRect();
  const c = chart.getBoundingClientRect();
  const half = tip.offsetWidth / 2;
  tip.style.left = `${Math.max(half, Math.min(c.width - half, a.left - c.left + a.width / 2))}px`;
}
const hide = (chart) => $$('.tip', chart).forEach((t) => t.remove());

const bandOf = (event) => event.target.closest?.('[data-bar]');
for (const type of ['pointerover', 'focusin']) document.addEventListener(type, (e) => bandOf(e) && show(bandOf(e)));
for (const type of ['pointerout', 'focusout']) document.addEventListener(type, (e) => bandOf(e) && hide(e.target.closest('.chart')));
