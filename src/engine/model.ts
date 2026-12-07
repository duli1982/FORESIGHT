/**
 * The FORESIGHT world model — one driver chain that every module reads from:
 *
 *   Demand (requisitions) → Workload (hours, net of AI) → Capacity (FTE × productive hours)
 *     → Gap (FTE vs sustainable 85 % utilisation) → Time-to-fill, cost, shortage risk
 *
 * It runs as a Monte Carlo simulation: each run draws how strong demand is, how high
 * attrition runs and how fast AI lands, so every output is a range (p10 / p50 / p90),
 * not a single guess.
 */
import type { Band, Dataset, Month, MonthlyActual, Projection, RunRecord, Scenario, TeamProjection } from '../types';
import { PRODUCTIVE_HOURS, SUSTAINABLE_UTIL, aiAdoption, timeToFill } from './ai';
import { forecastSeries } from './forecast';
import { addMonths, band, gauss, mean, monthRange, rng } from './util';

export const HORIZON = 25; // months: Dec 2026 → Dec 2028 with the sample as-of
const HIRING_LEAD_MONTHS = 2; // time from approving a hire to the recruiter starting

export interface SimOptions {
  runs?: number;
  seed?: number;
  horizon?: number;
}

type Metric = 'demand' | 'workloadHours' | 'capacityHours' | 'fte' | 'gapFte' | 'shortfallFte' | 'utilization' | 'timeToFill' | 'cost' | 'aiHoursSaved';
const METRICS: Metric[] = ['demand', 'workloadHours', 'capacityHours', 'fte', 'gapFte', 'shortfallFte', 'utilization', 'timeToFill', 'cost', 'aiHoursSaved'];

export function actualsFor(data: Dataset, teamId: string): MonthlyActual[] {
  return data.actuals.filter((a) => a.teamId === teamId).sort((a, b) => a.month.localeCompare(b.month));
}

export function simulate(data: Dataset, scenario: Scenario, opts: SimOptions = {}): Projection {
  const runs = opts.runs ?? 400;
  const horizon = opts.horizon ?? HORIZON;
  const rand = rng(opts.seed ?? 42);
  const months = monthRange(addMonths(data.asOf, 1), horizon);

  // Pre-compute per-team forecasts and starting state.
  const teamState = data.teams.map((team) => {
    const hist = actualsFor(data, team.id);
    const fc = forecastSeries(hist.map((h) => h.requisitions), hist.map((h) => h.month), months);
    const last12 = hist.slice(-12);
    return {
      team,
      fc,
      fte0: hist.at(-1)?.recruiterFte ?? 1,
      attrition: mean(last12.map((h) => h.attritionRate)),
    };
  });

  // samples[team][metric][month][run]
  const samples = teamState.map(() => Object.fromEntries(METRICS.map((m) => [m, months.map(() => new Array<number>(runs))])) as Record<Metric, number[][]>);
  const totals = Object.fromEntries(METRICS.map((m) => [m, months.map(() => new Array<number>(runs))])) as Record<Metric, number[][]>;
  const shortage = teamState.map(() => months.map(() => 0));
  const totalShortage = months.map(() => 0);
  const runRecords: RunRecord[] = [];

  for (let r = 0; r < runs; r++) {
    const demandZ = gauss(rand);
    const attritionZ = gauss(rand);
    const aiZ = gauss(rand);
    const aiSpeed = scenario.aiAcceleration * Math.exp(0.25 * aiZ);

    const monthTotals = months.map(() => ({ demand: 0, workload: 0, capacity: 0, fte: 0, gap: 0, cost: 0, saved: 0, ttfWeighted: 0, shortfall: 0 }));

    teamState.forEach((ts, ti) => {
      const { team, fc } = ts;
      const teamZ = gauss(rand);
      const fteTarget = ts.fte0 * (1 + scenario.budgetChange);
      let fte = ts.fte0;
      // Hires already in the pipeline: steady-state backfill of recent leavers.
      const pipeline: number[] = Array(HIRING_LEAD_MONTHS).fill(ts.fte0 * ts.attrition);

      months.forEach((_, h) => {
        const step = h + 1;
        const growth = Math.pow(1 + scenario.demandGrowth, step / 12);
        const noise = 0.75 * demandZ + 0.45 * teamZ + 0.3 * gauss(rand);
        const demand = Math.max(0, (fc.mean[h] + fc.sd[h] * noise) * growth);

        const adoption = aiAdoption(step, aiSpeed);
        const aiShare = team.aiCeiling * adoption;
        const grossHours = demand * team.hoursPerReq;
        const workload = grossHours * (1 - aiShare);

        // Headcount: leavers out, approved hires arrive after the lead time, capped by budget.
        const attrition = Math.max(0, ts.attrition + scenario.attritionShock + 0.004 * attritionZ);
        const leavers = fte * attrition;
        fte = Math.max(0, fte - leavers + (pipeline.shift() ?? 0));
        const inPipeline = pipeline.reduce((a, b) => a + b, 0);
        pipeline.push(Math.max(0, fteTarget - fte - inPipeline));

        const capacity = fte * PRODUCTIVE_HOURS;
        const utilization = capacity > 0 ? workload / capacity : 9.99;
        const gapFte = fte - workload / (PRODUCTIVE_HOURS * SUSTAINABLE_UTIL);
        const ttf = timeToFill(team.baseTimeToFill, utilization, team.aiCeiling, adoption);
        const cost = fte * team.costPerFte;
        const saved = grossHours * aiShare;

        const s = samples[ti];
        s.demand[h][r] = demand;
        s.workloadHours[h][r] = workload;
        s.capacityHours[h][r] = capacity;
        s.fte[h][r] = fte;
        s.gapFte[h][r] = gapFte;
        s.shortfallFte[h][r] = Math.max(0, -gapFte);
        s.utilization[h][r] = utilization;
        s.timeToFill[h][r] = ttf;
        s.cost[h][r] = cost;
        s.aiHoursSaved[h][r] = saved;
        if (gapFte < -1) shortage[ti][h]++;

        const t = monthTotals[h];
        t.demand += demand;
        t.workload += workload;
        t.capacity += capacity;
        t.fte += fte;
        t.gap += gapFte;
        t.shortfall += Math.max(0, -gapFte);
        t.cost += cost;
        t.saved += saved;
        t.ttfWeighted += ttf * demand;
      });
    });

    monthTotals.forEach((t, h) => {
      totals.demand[h][r] = t.demand;
      totals.workloadHours[h][r] = t.workload;
      totals.capacityHours[h][r] = t.capacity;
      totals.fte[h][r] = t.fte;
      totals.gapFte[h][r] = t.gap;
      totals.shortfallFte[h][r] = t.shortfall;
      totals.utilization[h][r] = t.capacity > 0 ? t.workload / t.capacity : 9.99;
      totals.timeToFill[h][r] = t.demand > 0 ? t.ttfWeighted / t.demand : 0;
      totals.cost[h][r] = t.cost;
      totals.aiHoursSaved[h][r] = t.saved;
      if (t.shortfall > 1) totalShortage[h]++;
    });

    const first12 = monthTotals.slice(0, 12);
    runRecords.push({
      demandZ,
      attritionZ,
      aiZ,
      avgUtil12: mean(first12.map((t) => t.workload / Math.max(1, t.capacity))),
      peakShortfall12: Math.max(...first12.map((t) => t.shortfall)),
    });
  }

  const toProjection = (teamId: string, s: Record<Metric, number[][]>, short: number[]): TeamProjection => {
    const bands = Object.fromEntries(METRICS.map((m) => [m, s[m].map((vals) => band(vals))])) as Record<Metric, Band[]>;
    return { teamId, months, ...bands, shortageProb: short.map((c) => c / runs) };
  };

  return {
    scenario,
    months,
    teams: teamState.map((ts, i) => toProjection(ts.team.id, samples[i], shortage[i])),
    total: toProjection('all', totals, totalShortage),
    runs: runRecords,
  };
}

/** Index of a month inside the projection horizon, or -1 when it is not in it. */
export function horizonIndex(p: Projection, m: Month): number {
  return p.months.indexOf(m);
}

export interface HistoryPoint {
  month: Month;
  requisitions: number;
  fte: number;
  utilization: number;
  timeToFill: number;
  attritionRate: number;
  slaBreachPct: number;
  gapFte: number;
}

/** Historical driver values for one team, or the whole CoE when teamId is 'all'. */
export function history(data: Dataset, teamId: string): HistoryPoint[] {
  const teams = teamId === 'all' ? data.teams : data.teams.filter((t) => t.id === teamId);
  const byMonth = new Map<Month, HistoryPoint & { _ttfW: number; _work: number; _attrW: number; _slaW: number }>();
  for (const team of teams) {
    for (const a of actualsFor(data, team.id)) {
      const monthsFromAsOf = monthDiff(a.month, data.asOf);
      const adoption = aiAdoption(monthsFromAsOf);
      const work = a.requisitions * team.hoursPerReq * (1 - team.aiCeiling * adoption);
      const cur = byMonth.get(a.month) ?? { month: a.month, requisitions: 0, fte: 0, utilization: 0, timeToFill: 0, attritionRate: 0, slaBreachPct: 0, gapFte: 0, _ttfW: 0, _work: 0, _attrW: 0, _slaW: 0 };
      cur.requisitions += a.requisitions;
      cur.fte += a.recruiterFte;
      cur._work += work;
      cur._ttfW += a.timeToFill * a.requisitions;
      cur._attrW += a.attritionRate * a.recruiterFte;
      cur._slaW += a.slaBreachPct * a.requisitions;
      cur.gapFte += a.recruiterFte - work / (PRODUCTIVE_HOURS * SUSTAINABLE_UTIL);
      byMonth.set(a.month, cur);
    }
  }
  return [...byMonth.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(({ _ttfW, _work, _attrW, _slaW, ...p }) => ({
      ...p,
      utilization: p.fte > 0 ? _work / (p.fte * PRODUCTIVE_HOURS) : 0,
      timeToFill: p.requisitions > 0 ? _ttfW / p.requisitions : 0,
      attritionRate: p.fte > 0 ? _attrW / p.fte : 0,
      slaBreachPct: p.requisitions > 0 ? _slaW / p.requisitions : 0,
    }));
}

/** Months from b to a (a − b). */
export function monthDiff(a: Month, b: Month): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (ya - yb) * 12 + (ma - mb);
}

export function teamProjection(p: Projection, teamId: string): TeamProjection {
  return teamId === 'all' ? p.total : p.teams.find((t) => t.teamId === teamId) ?? p.total;
}
