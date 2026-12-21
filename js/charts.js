// Small dependency-free SVG line chart with a crosshair + readout.
import { parseYmd, fmtDate, fmtW } from './store.js';

/**
 * mountLineChart(el, { series:[{label,color,points:[{date,y}],line:true,dots:true,width}], readout: (i)=>html, unit })
 * All series share one x (dates) and one y scale.
 */
export function mountLineChart(el, opts) {
  const W = 340, H = 190, P = { l: 34, r: 12, t: 12, b: 24 };
  const series = opts.series.filter((s) => s.points.length);
  if (!series.length) { el.innerHTML = `<div class="empty"><b>No data yet</b>${opts.empty || 'Log some sets to see your progress.'}</div>`; return; }
  const all = series.flatMap((s) => s.points);
  const xs = all.map((p) => parseYmd(p.date).getTime());
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x0 === x1) { x0 -= 3 * 864e5; x1 += 3 * 864e5; }
  let y0 = Math.min(...all.map((p) => p.y)), y1 = Math.max(...all.map((p) => p.y));
  const pad = Math.max((y1 - y0) * 0.15, opts.minPad ?? 2);
  y0 -= pad; y1 += pad;
  const step = niceStep((y1 - y0) / 4);
  y0 = Math.floor(y0 / step) * step; y1 = Math.ceil(y1 / step) * step;
  const X = (d) => P.l + ((parseYmd(d).getTime() - x0) / (x1 - x0)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);

  let g = '<g class="grid">';
  let ax = '<g class="axis">';
  for (let v = y0; v <= y1 + 1e-9; v += step) {
    g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}"/>`;
    ax += `<text x="${P.l - 6}" y="${Y(v) + 3}" text-anchor="end">${fmtW(Math.round(v * 10) / 10)}</text>`;
  }
  g += '</g>';
  // x labels: first, last, and one in the middle when wide enough
  const dates = [...new Set(all.map((p) => p.date))].sort();
  const xl = dates.length > 2 ? [dates[0], dates[Math.floor(dates.length / 2)], dates.at(-1)] : dates;
  xl.forEach((d, i) => { ax += `<text x="${X(d)}" y="${H - 6}" text-anchor="${i === 0 && xl.length > 1 ? 'start' : i === xl.length - 1 && xl.length > 1 ? 'end' : 'middle'}">${fmtDate(d)}</text>`; });
  ax += '</g>';

  let marks = '';
  for (const s of series) {
    const pts = s.points;
    if (s.line !== false && pts.length > 1) {
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.date).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
      marks += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="4 4"' : ''}/>`;
    }
    if (s.dots !== false) for (const p of pts) marks += `<circle cx="${X(p.date)}" cy="${Y(p.y)}" r="${s.r || 4}" fill="${s.color}" stroke="#0F110D" stroke-width="2" ${s.dotOpacity ? `opacity="${s.dotOpacity}"` : ''}/>`;
  }

  el.innerHTML = `<div class="readout"></div><div class="chart-wrap"><svg class="chart" viewBox="0 0 ${W} ${H}">${g}${ax}${marks}
    <g class="cross" style="display:none"><line y1="${P.t}" y2="${H - P.b}" stroke="#7E9A62" stroke-width="1" stroke-dasharray="3 3"/>${series.map((s) => `<circle r="6" fill="${s.color}" stroke="#0F110D" stroke-width="2.5"/>`).join('')}</g>
    <rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/></svg></div>
    ${series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')}</div>` : ''}`;

  const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), ro = el.querySelector('.readout');
  const show = (date) => {
    if (!date) { cross.style.display = 'none'; ro.innerHTML = opts.readout(null); return; }
    cross.style.display = '';
    const line = cross.querySelector('line'); line.setAttribute('x1', X(date)); line.setAttribute('x2', X(date));
    cross.querySelectorAll('circle').forEach((c, i) => {
      const p = series[i].points.find((q) => q.date === date);
      c.style.display = p ? '' : 'none';
      if (p) { c.setAttribute('cx', X(date)); c.setAttribute('cy', Y(p.y)); }
    });
    ro.innerHTML = opts.readout(date);
  };
  const pick = (ev) => {
    const r = svg.getBoundingClientRect();
    const x = ((ev.touches?.[0]?.clientX ?? ev.clientX) - r.left) / r.width * W;
    let best = null, bd = 1e9;
    for (const d of dates) { const dd = Math.abs(X(d) - x); if (dd < bd) { bd = dd; best = d; } }
    show(best);
  };
  svg.addEventListener('pointerdown', pick);
  svg.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'mouse') pick(e); });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(dates.at(-1)); });
  show(dates.at(-1));
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** Small trend line with a dot on the latest value. */
export function sparkline(vals, { w = 64, h = 28, stroke = 'var(--ink)', dot = 'var(--ink)', fill = false } = {}) {
  const lo = Math.min(...vals), span = Math.max(...vals) - lo, P = 5;
  const X = (i) => P + i / (vals.length - 1) * (w - 2 * P), Y = (v) => (span ? P + (1 - (v - lo) / span) * (h - 2 * P) : h / 2);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${fill ? `<path d="${d}V${h}H${P}Z" fill="${stroke}" opacity=".12"/>` : ''}<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${X(vals.length - 1)}" cy="${Y(vals.at(-1)).toFixed(1)}" r="4" fill="${dot}"/></svg>`;
}
