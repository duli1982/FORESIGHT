import type { Band, Dataset, Month, Projection } from '../types';
import { history, teamProjection } from '../engine/model';

export interface Snapshot {
  isForecast: boolean;
  utilization: Band;
  gapFte: Band;
  shortfallFte: Band;
  timeToFill: Band;
  aiHoursSaved: Band;
  cost: Band;
  demand: Band;
  fte: Band;
  shortageProb: number;
}

const point = (v: number): Band => ({ p10: v, p50: v, p90: v });

/** The state of a team (or the whole CoE) at the time-slider month: actuals today, forecast bands ahead. */
export function snapshot(data: Dataset, proj: Projection, teamId: string, cursor: Month): Snapshot {
  const i = proj.months.indexOf(cursor);
  if (i < 0) {
    const h = history(data, teamId).at(-1)!;
    const teams = teamId === 'all' ? data.teams : data.teams.filter((t) => t.id === teamId);
    const shortfall = teamId === 'all' ? data.teams.reduce((a, t) => a + Math.max(0, -(history(data, t.id).at(-1)?.gapFte ?? 0)), 0) : Math.max(0, -h.gapFte);
    return {
      isForecast: false,
      utilization: point(h.utilization),
      gapFte: point(h.gapFte),
      shortfallFte: point(shortfall),
      timeToFill: point(h.timeToFill),
      aiHoursSaved: point(0),
      cost: point(teams.reduce((a, t) => a + (history(data, t.id).at(-1)?.fte ?? 0) * t.costPerFte, 0)),
      demand: point(h.requisitions),
      fte: point(h.fte),
      shortageProb: h.gapFte < -1 ? 1 : 0,
    };
  }
  const tp = teamProjection(proj, teamId);
  return {
    isForecast: true,
    utilization: tp.utilization[i],
    gapFte: tp.gapFte[i],
    shortfallFte: tp.shortfallFte[i],
    timeToFill: tp.timeToFill[i],
    aiHoursSaved: tp.aiHoursSaved[i],
    cost: tp.cost[i],
    demand: tp.demand[i],
    fte: tp.fte[i],
    shortageProb: tp.shortageProb[i],
  };
}

export function fanSeries(data: Dataset, proj: Projection, teamId: string, key: 'requisitions' | 'utilization' | 'timeToFill' | 'gapFte' | 'fte') {
  const hist = history(data, teamId);
  const tp = teamProjection(proj, teamId);
  const fKey = key === 'requisitions' ? 'demand' : key;
  return {
    history: hist.map((h) => ({ month: h.month, value: h[key] })),
    forecast: proj.months.map((m, i) => ({ month: m, band: tp[fKey][i] })),
  };
}
