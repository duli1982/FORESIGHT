/**
 * The story of the data: what happened (last 12 months vs the 12 before) and what will happen
 * (the next 12 months of the active scenario). Every sentence is built from computed numbers,
 * and the same numbers become the numbered facts Gemini may cite when it writes the narrative.
 */
import type { Dataset, Month, Projection, Roster } from '../types';
import type { Fact } from '../ai/prompt';
import type { Warning } from './warnings';
import { SUSTAINABLE_UTIL } from './ai';
import { actualsFor, history } from './model';
import { addMonths, fmtMonth, fmtPct, mean, monthIndex, sum } from './util';

export interface TeamStory {
  id: string;
  name: string;
  reqsLast12: number;
  reqsPrev12: number | null;
  reqsNext12: number;
  hiresLast12: number;
  ttfLast12: number;
  ttfPrev12: number | null;
  slaLast12: number;
  fteLast12: number;
  /** Sourcing part of fteLast12, when the import knows it. */
  sourcerFteLast12: number | null;
  fteChange: number | null; // relative change vs previous 12 months
  peakUtilNext12: number;
  peakUtilMonth: Month;
}

export interface Story {
  asOf: Month;
  periodLast: [Month, Month];
  periodNext: [Month, Month];
  teams: TeamStory[];
  coe: {
    reqsLast12: number;
    reqsPrev12: number | null;
    reqsNext12: number;
    hiresLast12: number;
    hiresPrev12: number | null;
    ttfLast12: number;
    ttfPrev12: number | null;
    ttfNext12: number;
    slaLast12: number;
    busiestMonths: string[]; // calendar months, busiest first
    utilNow: number;
    peakUtilNext12: number;
    peakUtilMonth: Month;
    peakShortfallNext12: number;
  };
  happened: string[];
  willHappen: string[];
}

const pct = (a: number, b: number | null) => (b && b > 0 ? a / b - 1 : null);
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Weighted mean of a field over a window of a team's actuals; null when the window has no data. */
function windowStats(data: Dataset, teamId: string, from: Month, to: Month) {
  const rows = actualsFor(data, teamId).filter((a) => a.month >= from && a.month <= to);
  if (!rows.length) return null;
  const reqs = sum(rows.map((r) => r.requisitions));
  const hires = sum(rows.map((r) => r.hires));
  const w = (f: (r: (typeof rows)[number]) => number, by: (r: (typeof rows)[number]) => number) => {
    const tw = sum(rows.map(by));
    return tw > 0 ? sum(rows.map((r) => f(r) * by(r))) / tw : mean(rows.map(f));
  };
  return {
    months: rows.length,
    reqs,
    hires,
    ttf: w((r) => r.timeToFill, (r) => r.hires),
    sla: w((r) => r.slaBreachPct, (r) => r.hires),
    fte: mean(rows.map((r) => r.recruiterFte)),
    sourcerFte: rows.some((r) => r.sourcerFte !== undefined) ? mean(rows.map((r) => r.sourcerFte ?? 0)) : null,
  };
}

export function buildStory(data: Dataset, proj: Projection, warnings: Warning[]): Story {
  const asOf = data.asOf;
  const lastFrom = addMonths(asOf, -11);
  const prevFrom = addMonths(asOf, -23);
  const prevTo = addMonths(asOf, -12);
  const n12 = Math.min(12, proj.months.length);
  const nextMonths = proj.months.slice(0, n12);

  const teams: TeamStory[] = data.teams.map((team) => {
    const last = windowStats(data, team.id, lastFrom, asOf);
    const prev = windowStats(data, team.id, prevFrom, prevTo);
    const full = prev && prev.months >= 10; // compare only with a (near-)complete prior year
    const tp = proj.teams.find((t) => t.teamId === team.id)!;
    const utils = tp.utilization.slice(0, n12).map((b) => b.p50);
    const peak = utils.indexOf(Math.max(...utils));
    return {
      id: team.id,
      name: team.name,
      reqsLast12: last?.reqs ?? 0,
      reqsPrev12: full ? prev.reqs : null,
      reqsNext12: sum(tp.demand.slice(0, n12).map((b) => b.p50)),
      hiresLast12: last?.hires ?? 0,
      ttfLast12: last?.ttf ?? 0,
      ttfPrev12: full ? prev.ttf : null,
      slaLast12: last?.sla ?? 0,
      fteLast12: last?.fte ?? 0,
      sourcerFteLast12: last?.sourcerFte ?? null,
      fteChange: full && last ? pct(last.fte, prev.fte) : null,
      peakUtilNext12: utils[peak] ?? 0,
      peakUtilMonth: nextMonths[peak] ?? asOf,
    };
  });

  // CoE totals.
  const hist = history(data, 'all');
  const lastH = hist.filter((h) => h.month >= lastFrom);
  const prevH = hist.filter((h) => h.month >= prevFrom && h.month <= prevTo);
  const prevFull = prevH.length >= 10;
  const allLast = data.teams.map((t) => windowStats(data, t.id, lastFrom, asOf)).filter(Boolean);
  const allPrev = data.teams.map((t) => windowStats(data, t.id, prevFrom, prevTo)).filter(Boolean);
  const hiresW = (xs: typeof allLast, f: 'ttf' | 'sla') => {
    const h = sum(xs.map((x) => x!.hires));
    return h > 0 ? sum(xs.map((x) => x![f] * x!.hires)) / h : mean(xs.map((x) => x![f]));
  };

  // Busiest calendar months over all history (average requisitions per calendar month).
  const byCal = Array.from({ length: 12 }, () => [] as number[]);
  hist.forEach((h) => byCal[monthIndex(h.month)].push(h.requisitions));
  const calAvg = byCal.map((xs) => (xs.length ? mean(xs) : 0));
  const overall = mean(calAvg.filter((x) => x > 0));
  const busiest = calAvg
    .map((v, i) => ({ v, i }))
    .filter((x) => x.v > overall * 1.1)
    .sort((a, b) => b.v - a.v)
    .slice(0, 2)
    .map((x) => MONTH_NAMES[x.i]);

  const t = proj.total;
  const utilNext = t.utilization.slice(0, n12).map((b) => b.p50);
  const peakI = utilNext.indexOf(Math.max(...utilNext));
  const coe: Story['coe'] = {
    reqsLast12: sum(lastH.map((h) => h.requisitions)),
    reqsPrev12: prevFull ? sum(prevH.map((h) => h.requisitions)) : null,
    reqsNext12: sum(t.demand.slice(0, n12).map((b) => b.p50)),
    hiresLast12: sum(allLast.map((x) => x!.hires)),
    hiresPrev12: prevFull ? sum(allPrev.map((x) => x!.hires)) : null,
    ttfLast12: hiresW(allLast, 'ttf'),
    ttfPrev12: prevFull ? hiresW(allPrev, 'ttf') : null,
    ttfNext12: mean(t.timeToFill.slice(0, n12).map((b) => b.p50)),
    slaLast12: hiresW(allLast, 'sla'),
    busiestMonths: busiest,
    utilNow: hist.at(-1)?.utilization ?? 0,
    peakUtilNext12: utilNext[peakI] ?? 0,
    peakUtilMonth: nextMonths[peakI] ?? asOf,
    peakShortfallNext12: Math.max(...t.shortfallFte.slice(0, n12).map((b) => b.p50)),
  };

  return {
    asOf,
    periodLast: [lastFrom, asOf],
    periodNext: [nextMonths[0], nextMonths.at(-1)!],
    teams,
    coe,
    happened: [...happenedSentences(coe, teams), ...(data.roster ? rosterSentences(data.roster, (id) => data.teams.find((x) => x.id === id)?.name ?? id) : [])],
    willHappen: willHappenSentences(coe, teams, warnings),
  };
}

function happenedSentences(c: Story['coe'], teams: TeamStory[]): string[] {
  const out: string[] = [];
  const d = pct(c.reqsLast12, c.reqsPrev12);
  out.push(
    `${Math.round(c.reqsLast12).toLocaleString('en-GB')} requisitions opened in the last 12 months` +
      (d === null ? '.' : `, ${signed(d)} on the year before (${Math.round(c.reqsPrev12!).toLocaleString('en-GB')}).`),
  );
  const h = pct(c.hiresLast12, c.hiresPrev12);
  out.push(`${Math.round(c.hiresLast12).toLocaleString('en-GB')} hires${h === null ? '' : ` (${signed(h)})`}, filled in ${Math.round(c.ttfLast12)} days on average${c.ttfPrev12 ? ` (was ${Math.round(c.ttfPrev12)})` : ''}.`);
  if (c.slaLast12 > 0.15) out.push(`${fmtPct(c.slaLast12)} of hires missed their time-to-fill goal.`);

  const movers = teams
    .map((t) => ({ t, d: pct(t.reqsLast12, t.reqsPrev12) }))
    .filter((x): x is { t: TeamStory; d: number } => x.d !== null && Math.abs(x.d) >= 0.15 && x.t.reqsPrev12! >= 40)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 3);
  for (const { t, d } of movers) out.push(`${t.name} demand ${d > 0 ? 'grew' : 'fell'} ${Math.abs(Math.round(d * 100))}% (${Math.round(t.reqsPrev12!)} → ${Math.round(t.reqsLast12)} requisitions).`);

  const slow = [...teams].filter((t) => t.ttfPrev12 && t.ttfLast12 > t.ttfPrev12 * 1.15).sort((a, b) => b.ttfLast12 / b.ttfPrev12! - a.ttfLast12 / a.ttfPrev12!)[0];
  if (slow) out.push(`${slow.name} got slower: ${Math.round(slow.ttfPrev12!)} → ${Math.round(slow.ttfLast12)} days to fill.`);
  const thinner = teams.filter((t) => t.fteChange !== null && t.fteChange < -0.15).sort((a, b) => a.fteChange! - b.fteChange!)[0];
  if (thinner) out.push(`${thinner.name} lost ${Math.abs(Math.round(thinner.fteChange! * 100))}% of its recruiter capacity.`);
  if (c.busiestMonths.length) out.push(`Demand peaks in ${c.busiestMonths.join(' and ')}.`);
  return out;
}

function willHappenSentences(c: Story['coe'], teams: TeamStory[], warnings: Warning[]): string[] {
  const out: string[] = [];
  const d = pct(c.reqsNext12, c.reqsLast12);
  out.push(
    `About ${Math.round(c.reqsNext12).toLocaleString('en-GB')} requisitions expected in the next 12 months` +
      (d === null ? '.' : `, ${signed(d)} on the last 12.`),
  );
  const over = teams.filter((t) => t.peakUtilNext12 > SUSTAINABLE_UTIL).sort((a, b) => b.peakUtilNext12 - a.peakUtilNext12);
  if (over.length) {
    out.push(
      `${over.map((t) => t.name).join(', ')} ${over.length === 1 ? 'runs' : 'run'} above a sustainable load, peaking at ${fmtPct(over[0].peakUtilNext12)} in ${fmtMonth(over[0].peakUtilMonth)}.`,
    );
  } else out.push(`No team is expected to go above a sustainable load (85%); the CoE peaks at ${fmtPct(c.peakUtilNext12)} in ${fmtMonth(c.peakUtilMonth)}.`);
  if (c.peakShortfallNext12 >= 0.5) out.push(`At the worst point, stretched teams are ${c.peakShortfallNext12.toFixed(1)} recruiter FTE short.`);
  out.push(`Time-to-fill averages ${Math.round(c.ttfNext12)} days${c.ttfLast12 ? ` (${Math.round(c.ttfLast12)} in the last 12 months)` : ''}.`);
  const growers = teams
    .map((t) => ({ t, d: pct(t.reqsNext12, t.reqsLast12) }))
    .filter((x): x is { t: TeamStory; d: number } => x.d !== null && Math.abs(x.d) >= 0.2 && x.t.reqsLast12 >= 40) // skip % swings on tiny volumes
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 2);
  for (const { t, d } of growers) out.push(`${t.name} demand is set to ${d > 0 ? 'rise' : 'fall'} about ${Math.abs(Math.round(d * 100))}%.`);
  const top = warnings.find((w) => w.severity === 'critical' || w.severity === 'serious');
  if (top) out.push(`Most urgent: ${top.title}.`);
  return out;
}

/** Numbered facts for Gemini: the story sentences plus a per-team line. */
export function storyFacts(s: Story, data: Dataset, scenarioName: string): Fact[] {
  const lines = [
    `Data: ${data.source === 'sample' ? 'sample dataset' : 'imported ATS exports'}, actuals up to ${fmtMonth(s.asOf)}. "Last 12 months" = ${fmtMonth(s.periodLast[0])}–${fmtMonth(s.periodLast[1])}; forecast scenario: ${scenarioName}.`,
    ...s.happened.map((x) => `Happened: ${x}`),
    ...s.willHappen.map((x) => `Forecast: ${x}`),
    ...s.teams.map(
      (t) =>
        `${t.name}: last 12 months ${Math.round(t.reqsLast12)} requisitions${t.reqsPrev12 !== null ? ` (prior year ${Math.round(t.reqsPrev12)})` : ''}, ${Math.round(t.hiresLast12)} hires, ${Math.round(t.ttfLast12)} days to fill, ${fmtPct(t.slaLast12)} missed the goal, about ${t.fteLast12.toFixed(1)} delivery FTE${t.sourcerFteLast12 !== null ? ` (${t.sourcerFteLast12.toFixed(1)} of it sourcing)` : ''}; next 12 months about ${Math.round(t.reqsNext12)} requisitions, peak load ${fmtPct(t.peakUtilNext12)} in ${fmtMonth(t.peakUtilMonth)}.`,
    ),
  ];
  if (data.meta) lines.push(`Estimated, not measured: ${data.meta.mapping.filter((m) => m.estimated).map((m) => m.field.toLowerCase()).join(', ')}.`);
  return lines.slice(0, 40).map((text, i) => ({ id: `F${i + 1}`, text }));
}

export interface StoryNarrative {
  headline: string;
  happened: { text: string; evidence: string[] }[];
  willHappen: { text: string; evidence: string[] }[];
  actions: { text: string; evidence: string[] }[];
  model: string;
}

/** Parse and sanitise Gemini's story; invented fact IDs are dropped. */
export function parseStory(raw: string, facts: Fact[], model: string): StoryNarrative {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.');
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  const ids = new Set(facts.map((f) => f.id));
  const list = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .slice(0, 6)
      .map((x: Record<string, unknown>) => ({
        text: String(x?.text ?? ''),
        evidence: Array.isArray(x?.evidence) ? x.evidence.map(String).filter((id: string) => ids.has(id)) : [],
      }))
      .filter((x) => x.text);
  const story = { headline: String(obj.headline ?? ''), happened: list(obj.happened), willHappen: list(obj.willHappen), actions: list(obj.actions), model };
  if (!story.headline || !story.happened.length || !story.willHappen.length) throw new Error('The model response was incomplete.');
  return story;
}

/** Plain sentences about sourcing for the Story page and Gemini facts. */
export function rosterSentences(r: Roster, teamName: (id: string) => string): string[] {
  const src = r.roles.find((x) => x.role === 'sourcer')!;
  const rec = r.roles.find((x) => x.role === 'recruiter')!;
  const fte = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const top = Object.entries(src.fteByTeam).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const out = [
    `${src.confirmed} sourcers (${fte(src.fteByTeam).toFixed(1)} FTE) and ${rec.confirmed} recruiters (${fte(rec.fteByTeam).toFixed(1)} FTE) are active, most sourcing in ${top.map(([id, n]) => `${teamName(id)} ${n.toFixed(1)}`).join(', ')}.`,
  ];
  const yearQs = r.quarters.filter((q) => q.role === 'sourcer').slice(-4);
  const joined = yearQs.reduce((a, q) => a + q.joined, 0);
  const left = yearQs.slice(0, -1).reduce((a, q) => a + q.left, 0);
  if (joined || left) out.push(`Over the last 4 quarters ${joined} sourcers were added and ${left} stopped appearing on new requisitions.`);
  const latest = yearQs.at(-1);
  if (latest?.joined) {
    const where = Object.entries(latest.joinedByTeam).map(([id, n]) => `${n} on ${teamName(id)}`).join(', ');
    out.push(`${latest.joined} sourcer${latest.joined === 1 ? ' was' : 's were'} added in ${latest.quarter} (${where}).`);
  }
  return out;
}
