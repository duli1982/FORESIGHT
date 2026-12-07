/**
 * Hand-built SVG charts (no chart library): fan chart for forecasts with uncertainty,
 * multi-line comparison for scenarios, and a scatter for the AI radar.
 * Thin marks, recessive grid, one y-axis, hover tooltip on every chart.
 */
import { useState, type ReactNode } from 'react';
import type { Band, Month } from '../types';
import { fmtMonth, fmtMonthShort } from '../engine/util';
import { useWidth } from './common';

const M = { top: 14, right: 16, bottom: 26, left: 52 };

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!isFinite(min) || !isFinite(max)) return [];
  if (min === max) return [min];
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

function domain(values: number[], extra: number[] = [], zero = false): [number, number] {
  const all = [...values, ...extra].filter((v) => isFinite(v));
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (zero) lo = Math.min(0, lo);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.08;
  return [zero && lo >= 0 ? lo : lo - pad, hi + pad];
}

function Tooltip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className="tooltip" style={{ left: x, top: y }}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export interface FanChartProps {
  history: { month: Month; value: number }[];
  forecast: { month: Month; band: Band }[];
  marker?: Month;
  asOf: Month;
  format: (v: number) => string;
  refLine?: { value: number; label: string };
  height?: number;
  color?: string;
  label: string;
  zero?: boolean;
}

export function FanChart({ history, forecast, marker, asOf, format, refLine, height = 250, color = 'var(--series-1)', label, zero }: FanChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const months = [...history.map((h) => h.month), ...forecast.map((f) => f.month)];
  const n = months.length;
  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;
  const [y0, y1] = domain(
    [...history.map((h) => h.value), ...forecast.flatMap((f) => [f.band.p10, f.band.p90])],
    refLine ? [refLine.value] : [],
    zero,
  );
  const x = (i: number) => M.left + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const y = (v: number) => M.top + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  const hn = history.length;
  // Forecast drawn from the last actual so the line is continuous.
  const anchor = history.at(-1);
  const fIdx = (k: number) => hn + k;
  const bandPath = forecast.length
    ? [
        anchor ? `M${x(hn - 1)},${y(anchor.value)}` : `M${x(fIdx(0))},${y(forecast[0].band.p90)}`,
        ...forecast.map((f, k) => `L${x(fIdx(k))},${y(f.band.p90)}`),
        ...forecast.map((_, k) => `L${x(fIdx(forecast.length - 1 - k))},${y(forecast[forecast.length - 1 - k].band.p10)}`),
        anchor ? `L${x(hn - 1)},${y(anchor.value)}Z` : 'Z',
      ].join(' ')
    : '';
  const histPath = history.map((h, i) => `${i ? 'L' : 'M'}${x(i)},${y(h.value)}`).join(' ');
  const p50Path = [anchor ? `M${x(hn - 1)},${y(anchor.value)}` : '', ...forecast.map((f, k) => `${!anchor && k === 0 ? 'M' : 'L'}${x(fIdx(k))},${y(f.band.p50)}`)].join(' ');
  const ticks = niceTicks(y0, y1);
  const asOfIdx = months.indexOf(asOf);
  const markerIdx = marker ? months.indexOf(marker) : -1;
  const xTickEvery = n > 36 ? 6 : 3;

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left) / rect.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const hovered = hover === null ? null : hover < hn ? { kind: 'actual' as const, h: history[hover] } : { kind: 'forecast' as const, f: forecast[hover - hn] };

  return (
    <div className="chart" ref={ref}>
      <div className="legend">
        <span><i style={{ background: color }} />Actual</span>
        <span style={{ color }}><i className="dash" style={{ background: color }} /><span style={{ color: 'var(--text-secondary)' }}>Forecast (median)</span></span>
        <span><i className="band" style={{ background: color }} />80% range (p10–p90)</span>
        {refLine && <span><i style={{ background: 'var(--text-muted)' }} />{refLine.label}</span>}
      </div>
      <svg width={width} height={height} role="img" aria-label={`${label}: actuals and forecast`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
            <text x={M.left - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {months.map((m, i) => (i % xTickEvery === 0 ? <text key={m} x={x(i)} y={height - 6} textAnchor="middle">{fmtMonthShort(m)}</text> : null))}
        {asOfIdx >= 0 && (
          <g>
            <rect x={x(asOfIdx)} y={M.top} width={Math.max(0, width - M.right - x(asOfIdx))} height={ih} fill="rgba(255,255,255,0.018)" />
            <line x1={x(asOfIdx)} x2={x(asOfIdx)} y1={M.top} y2={M.top + ih} stroke="var(--axis)" strokeDasharray="2 3" />
            <text x={x(asOfIdx) + 6} y={M.top + 10} style={{ fill: 'var(--text-muted)' }}>Today → future</text>
          </g>
        )}
        {refLine && <line x1={M.left} x2={width - M.right} y1={y(refLine.value)} y2={y(refLine.value)} stroke="var(--text-muted)" strokeDasharray="5 4" strokeWidth={1.2} />}
        <path d={bandPath} fill={color} opacity={0.2} />
        <path d={histPath} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        <path d={p50Path} fill="none" stroke={color} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />
        {markerIdx >= 0 && (
          <g>
            <line x1={x(markerIdx)} x2={x(markerIdx)} y1={M.top} y2={M.top + ih} stroke="var(--accent)" strokeWidth={1.5} />
            <circle cx={x(markerIdx)} cy={y(markerIdx < hn ? history[markerIdx].value : forecast[markerIdx - hn].band.p50)} r={5} fill="var(--accent)" stroke="var(--surface-1)" strokeWidth={2} />
          </g>
        )}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} stroke="var(--text-muted)" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(hovered?.kind === 'actual' ? hovered.h.value : hovered!.f.band.p50)} r={4.5} fill={color} stroke="var(--surface-1)" strokeWidth={2} />
          </g>
        )}
        <rect x={M.left} y={M.top} width={iw} height={ih} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover !== null && hovered && (
        <Tooltip x={x(hover)} y={y(hovered.kind === 'actual' ? hovered.h.value : hovered.f.band.p50)}>
          <div className="tt-title">{fmtMonth(months[hover])} · {hovered.kind === 'actual' ? 'actual' : 'forecast'}</div>
          {hovered.kind === 'actual' ? (
            <div className="tt-row"><span>{label}</span><b>{format(hovered.h.value)}</b></div>
          ) : (
            <>
              <div className="tt-row"><span>Median</span><b>{format(hovered.f.band.p50)}</b></div>
              <div className="tt-row"><span>80% range</span><b>{format(hovered.f.band.p10)} – {format(hovered.f.band.p90)}</b></div>
            </>
          )}
        </Tooltip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export interface LineSeries {
  id: string;
  name: string;
  color: string;
  values: number[];
  dashed?: boolean;
}

export function LineCompare({ months, series, format, refLine, height = 270, marker, label }: { months: Month[]; series: LineSeries[]; format: (v: number) => string; refLine?: { value: number; label: string }; height?: number; marker?: Month; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const right = 118; // room for direct end labels
  const iw = width - M.left - right;
  const ih = height - M.top - M.bottom;
  const n = months.length;
  const [y0, y1] = domain(series.flatMap((s) => s.values), refLine ? [refLine.value] : []);
  const x = (i: number) => M.left + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const y = (v: number) => M.top + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  const ticks = niceTicks(y0, y1);
  const markerIdx = marker ? months.indexOf(marker) : -1;

  // Direct labels at line ends, nudged apart so they never collide.
  const ends = series.map((s) => ({ s, y: y(s.values.at(-1) ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;

  return (
    <div className="chart" ref={ref}>
      <div className="legend">
        {series.map((s) => (
          <span key={s.id}><i style={{ background: s.color }} />{s.name}</span>
        ))}
        {refLine && <span><i style={{ background: 'var(--text-muted)' }} />{refLine.label}</span>}
      </div>
      <svg width={width} height={height} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={M.left + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} />
            <text x={M.left - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {months.map((m, i) => (i % 3 === 0 ? <text key={m} x={x(i)} y={height - 6} textAnchor="middle">{fmtMonthShort(m)}</text> : null))}
        {refLine && <line x1={M.left} x2={M.left + iw} y1={y(refLine.value)} y2={y(refLine.value)} stroke="var(--text-muted)" strokeDasharray="5 4" />}
        {markerIdx >= 0 && <line x1={x(markerIdx)} x2={x(markerIdx)} y1={M.top} y2={M.top + ih} stroke="var(--accent)" strokeWidth={1.5} />}
        {series.map((s) => (
          <path key={s.id} d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" />
        ))}
        {ends.map(({ s, y: ly }) => (
          <text key={s.id} x={M.left + iw + 8} y={ly + 4} style={{ fill: 'var(--text-primary)' }}>{s.name}</text>
        ))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} stroke="var(--text-muted)" />
            {series.map((s) => <circle key={s.id} cx={x(hover)} cy={y(s.values[hover])} r={4} fill={s.color} stroke="var(--surface-1)" strokeWidth={2} />)}
          </g>
        )}
        <rect
          x={M.left} y={M.top} width={iw} height={ih} fill="transparent"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
          }}
          onMouseLeave={() => setHover(null)}
        />
      </svg>
      {hover !== null && (
        <Tooltip x={x(hover)} y={Math.min(...series.map((s) => y(s.values[hover])))}>
          <div className="tt-title">{fmtMonth(months[hover])}</div>
          {[...series].sort((a, b) => b.values[hover] - a.values[hover]).map((s) => (
            <div className="tt-row" key={s.id}><span><span className="sw" style={{ background: s.color }} />{s.name}</span><b>{format(s.values[hover])}</b></div>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export interface ScatterPoint {
  id: string;
  x: number;
  y: number;
  r: number;
  label: string;
  tooltip: ReactNode;
}

export function Scatter({ points, xLabel, yLabel, xCut, yCut, formatY, quadrants, height = 380, selected, onSelect }: {
  points: ScatterPoint[]; xLabel: string; yLabel: string; xCut: number; yCut: number; formatY: (v: number) => string;
  quadrants: [string, string, string, string]; // TL, TR, BL, BR
  height?: number; selected?: string; onSelect?: (id: string) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const m = { ...M, bottom: 40, left: 60 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const x0 = 0.3, x1 = 1;
  const [, yMax] = domain(points.map((p) => p.y), [], true);
  const x = (v: number) => m.left + ((v - x0) / (x1 - x0)) * iw;
  const y = (v: number) => m.top + ih - (v / yMax) * ih;
  const ticks = niceTicks(0, yMax);
  const hp = points.find((p) => p.id === hover);
  const qStyle = { fill: 'var(--text-muted)', fontSize: 11, letterSpacing: '0.08em' } as const;

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={`${yLabel} by ${xLabel}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.left} x2={m.left + iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} />
            <text x={m.left - 8} y={y(t) + 4} textAnchor="end">{formatY(t)}</text>
          </g>
        ))}
        {[0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((t) => <text key={t} x={x(t)} y={m.top + ih + 16} textAnchor="middle">{Math.round(t * 100)}</text>)}
        <text x={m.left + iw / 2} y={height - 4} textAnchor="middle">{xLabel} →</text>
        <line x1={x(xCut)} x2={x(xCut)} y1={m.top} y2={m.top + ih} stroke="var(--axis)" strokeDasharray="3 4" />
        <line x1={m.left} x2={m.left + iw} y1={y(yCut)} y2={y(yCut)} stroke="var(--axis)" strokeDasharray="3 4" />
        <text x={m.left + 8} y={m.top + 12} style={qStyle}>{quadrants[0].toUpperCase()}</text>
        <text x={m.left + iw - 8} y={m.top + 12} textAnchor="end" style={{ ...qStyle, fill: 'var(--accent)' }}>{quadrants[1].toUpperCase()}</text>
        <text x={m.left + 8} y={m.top + ih - 8} style={qStyle}>{quadrants[2].toUpperCase()}</text>
        <text x={m.left + iw - 8} y={m.top + ih - 8} textAnchor="end" style={qStyle}>{quadrants[3].toUpperCase()}</text>
        {[...points].sort((a, b) => b.r - a.r).map((p) => {
          const on = p.id === selected || p.id === hover;
          return (
            <g key={p.id} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} onClick={() => onSelect?.(p.id)} style={{ cursor: onSelect ? 'pointer' : 'default' }}>
              <circle cx={x(p.x)} cy={y(p.y)} r={Math.max(p.r, 14)} fill="transparent" />
              <circle cx={x(p.x)} cy={y(p.y)} r={p.r} fill="var(--series-1)" fillOpacity={on ? 0.9 : 0.55} stroke={on ? 'var(--text-primary)' : 'var(--surface-1)'} strokeWidth={2} />
            </g>
          );
        })}
        {placeLabels(points.filter((p) => p.y >= yCut || p.id === selected).slice(0, 7), x, y).map((l) => (
          <text key={`l-${l.id}`} x={l.lx} y={l.ly} style={{ fill: 'var(--text-primary)', pointerEvents: 'none' }}>{l.label}</text>
        ))}
      </svg>
      {hp && <Tooltip x={x(hp.x)} y={y(hp.y) - hp.r}>{hp.tooltip}</Tooltip>}
    </div>
  );
}

/** Greedy label placement: put each label right of its bubble and push it down until it clears earlier ones. */
function placeLabels(points: ScatterPoint[], x: (v: number) => number, y: (v: number) => number) {
  const LINE = 14;
  const CHAR = 6.2; // approx. width of an 11px character
  const placed: { id: string; label: string; lx: number; ly: number; w: number }[] = [];
  for (const p of [...points].sort((a, b) => b.y - a.y)) {
    const lx = x(p.x) + p.r + 5;
    const w = p.label.length * CHAR;
    let ly = y(p.y) + 4;
    let guard = 0;
    while (placed.some((q) => Math.abs(q.ly - ly) < LINE && lx < q.lx + q.w && q.lx < lx + w) && guard++ < 20) ly += LINE;
    placed.push({ id: p.id, label: p.label, lx, ly, w });
  }
  return placed;
}

/* ------------------------------------------------------------------ */

export function Sparkline({ values, color = 'var(--series-1)', width = 120, height = 32, splitAt }: { values: number[]; color?: string; width?: number; height?: number; splitAt?: number }) {
  if (values.length < 2) return null;
  const [lo, hi] = domain(values);
  const x = (i: number) => (i / (values.length - 1)) * width;
  const y = (v: number) => height - 2 - ((v - lo) / (hi - lo || 1)) * (height - 4);
  const pts = values.map((v, i) => `${x(i)},${y(v)}`);
  const cut = splitAt ?? values.length;
  return (
    <svg width={width} height={height} aria-hidden>
      <polyline points={pts.slice(0, cut).join(' ')} fill="none" stroke={color} strokeWidth={1.6} />
      {cut < values.length && <polyline points={pts.slice(cut - 1).join(' ')} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray="3 3" />}
    </svg>
  );
}
