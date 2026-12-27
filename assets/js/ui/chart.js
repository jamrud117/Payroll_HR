// Grafik batang bertumpuk per hari, dengan keterangan saat disentuh atau difokus

import { $$, html, paint } from '../core/dom.js';

/**
 * @param rows   [{ label, title, values: [n, n, ...] }]
 * @param series [{ label, color }]
 */
export function stackedBars(rows, series, { height = 210 } = {}) {
  const width = 760;
  const left = 34;
  const bottom = 24;
  const plot = height - bottom - 8;
  const peak = Math.max(1, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
  const step = niceStep(peak / 3);
  const top = Math.ceil(peak / step) * step;
  const y = (v) => 8 + plot - (v / top) * plot;
  const band = (width - left) / rows.length;
  const bar = Math.min(22, band * 0.62);
  const every = Math.ceil(rows.length / 11);

  const grid = [];
  for (let v = 0; v <= top; v += step) grid.push(v);

  return html`<div class="chart" data-chart='${JSON.stringify({ rows, series })}'>
    <svg viewBox="0 0 ${width} ${height}" role="group">
      ${grid.map((v) => html`<line class="${v ? 'gridline' : 'axis'}" x1="${left}" x2="${width}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`)}
      ${rows.map((row, i) => {
        const cx = left + band * (i + 0.5);
        let level = 0;
        const last = row.values.findLastIndex((v) => v > 0);
        const blocks = row.values.map((value, s) => {
          if (!value) return '';
          const y1 = y(level + value);
          const y0 = y(level) - (level ? 2 : 0);
          level += value;
          const h = Math.max(1.5, y0 - y1);
          const r = s === last ? Math.min(3.5, h) : 0;
          const x0 = cx - bar / 2;
          return html`<path fill="${series[s].color}" d="M${x0} ${y0}V${y1 + r}Q${x0} ${y1} ${x0 + r} ${y1}H${x0 + bar - r}Q${x0 + bar} ${y1} ${x0 + bar} ${y1 + r}V${y0}Z"/>`;
        });
        return html`${blocks}${i % every === 0 && html`<text x="${cx}" y="${height - 6}" text-anchor="middle">${row.label}</text>`}
          <rect class="band" data-bar="${i}" tabindex="0" role="img" aria-label="${row.title}: ${series.map((s, n) => `${s.label} ${row.values[n]}`).join(', ')}" x="${cx - band / 2}" y="0" width="${band}" height="${height - bottom}"/>`;
      })}
    </svg>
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
  tip.style.top = `${Math.max(tip.offsetHeight + 8, 40)}px`;
}
const hide = (chart) => $$('.tip', chart).forEach((t) => t.remove());

for (const type of ['pointerover', 'focusin']) document.addEventListener(type, (e) => e.target.matches?.('[data-bar]') && show(e.target));
for (const type of ['pointerout', 'focusout']) document.addEventListener(type, (e) => e.target.matches?.('[data-bar]') && hide(e.target.closest('.chart')));
