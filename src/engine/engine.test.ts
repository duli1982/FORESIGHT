import { describe, expect, it } from 'vitest';
import { sampleDataset } from '../data/sampleData';
import { parseActualsCsv, CSV_TEMPLATE } from '../data/importCsv';
import { buildFacts, parseBrief, rulesBrief } from '../ai/brief';
import { aiAdoption } from './ai';
import { forecastSeries } from './forecast';
import { calibration, type LedgerEntry } from './ledger';
import { history, simulate } from './model';
import { runPremortem } from './premortem';
import { scoreProcesses } from './radar';
import { BASELINE, PRESETS } from './scenarios';
import { reskillPlan, skillOutlook } from './skills';
import { addMonths, band, monthRange } from './util';
import { detectWarnings } from './warnings';

const data = sampleDataset();
const opts = { runs: 200, seed: 7 };
const base = simulate(data, BASELINE, opts);
const p12 = (proj: ReturnType<typeof simulate>, key: 'gapFte' | 'utilization' | 'workloadHours' | 'fte') => proj.total[key][11].p50;

describe('util', () => {
  it('adds months across year boundaries', () => {
    expect(addMonths('2026-11', 2)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
  it('orders percentile bands', () => {
    const b = band([5, 1, 9, 3, 7]);
    expect(b.p10).toBeLessThanOrEqual(b.p50);
    expect(b.p50).toBeLessThanOrEqual(b.p90);
  });
});

describe('forecast', () => {
  it('continues a clean linear trend', () => {
    const months = monthRange('2024-01', 24);
    const ys = months.map((_, i) => 100 + 2 * i);
    const fc = forecastSeries(ys, months, monthRange('2026-01', 3));
    expect(fc.slopePerMonth).toBeCloseTo(2, 5);
    expect(fc.mean[0]).toBeGreaterThan(146);
    expect(fc.mean[0]).toBeLessThan(150);
  });
  it('learns seasonality and widens uncertainty with horizon', () => {
    const months = monthRange('2024-01', 36);
    const ys = months.map((m) => (m.endsWith('-09') ? 200 : 100));
    const fc = forecastSeries(ys, months, monthRange('2027-01', 12));
    expect(fc.mean[8]).toBeGreaterThan(fc.mean[0] * 1.5); // September peak
    expect(fc.sd[11]).toBeGreaterThan(fc.sd[0]);
  });
});

describe('AI adoption curve', () => {
  it('rises over time and faster with acceleration', () => {
    expect(aiAdoption(12)).toBeGreaterThan(aiAdoption(0));
    expect(aiAdoption(12, 2)).toBeGreaterThan(aiAdoption(12, 1));
    expect(aiAdoption(1000)).toBeLessThanOrEqual(0.85);
  });
});

describe('simulation', () => {
  it('produces ordered bands for every team and month', () => {
    expect(base.teams).toHaveLength(data.teams.length);
    for (const tp of [...base.teams, base.total]) {
      tp.gapFte.forEach((b) => {
        expect(b.p10).toBeLessThanOrEqual(b.p50);
        expect(b.p50).toBeLessThanOrEqual(b.p90);
      });
      tp.shortageProb.forEach((p) => expect(p).toBeGreaterThanOrEqual(0));
    }
  });
  it('is reproducible with the same seed', () => {
    expect(simulate(data, BASELINE, opts).total.gapFte[5].p50).toBe(base.total.gapFte[5].p50);
  });
  it('higher demand widens the shortage', () => {
    const surge = simulate(data, PRESETS.find((s) => s.id === 'surge')!, opts);
    expect(p12(surge, 'gapFte')).toBeLessThan(p12(base, 'gapFte'));
  });
  it('a budget cut lowers headcount', () => {
    const squeeze = simulate(data, PRESETS.find((s) => s.id === 'squeeze')!, opts);
    expect(p12(squeeze, 'fte')).toBeLessThan(p12(base, 'fte'));
  });
  it('faster AI adoption reduces workload', () => {
    const leap = simulate(data, PRESETS.find((s) => s.id === 'ai-leap')!, opts);
    expect(p12(leap, 'workloadHours')).toBeLessThan(p12(base, 'workloadHours'));
  });
  it('baseline keeps headcount near today with full backfill', () => {
    const today = history(data, 'all').at(-1)!.fte;
    expect(Math.abs(p12(base, 'fte') - today) / today).toBeLessThan(0.05);
  });
});

describe('early warnings', () => {
  it('flags the fast-growing tech team and orders by severity', () => {
    const ws = detectWarnings(data, base);
    expect(ws.some((w) => w.teamId === 'tech' && w.severity !== 'good')).toBe(true);
    const rank = { critical: 0, serious: 1, warning: 2, good: 3 };
    for (let i = 1; i < ws.length; i++) expect(rank[ws[i].severity]).toBeGreaterThanOrEqual(rank[ws[i - 1].severity]);
  });
});

describe('AI radar', () => {
  it('scores, ranks by value and assigns quadrants', () => {
    const items = scoreProcesses(data.processes, data.teams);
    expect(items[0].annualValue).toBeGreaterThanOrEqual(items[1].annualValue);
    expect(items.some((i) => i.quadrant === 'Quick win')).toBe(true);
    items.forEach((i) => expect(i.paybackMonths).toBeGreaterThan(0));
  });
});

describe('skills', () => {
  it('rising skills grow and declining skills shrink with AI', () => {
    const out = skillOutlook(data.skills, data.asOf, BASELINE);
    const rising = out.find((o) => o.skill.name === 'AI agent orchestration')!;
    const declining = out.find((o) => o.skill.name === 'Manual CV screening')!;
    expect(rising.points[2].demand).toBeGreaterThan(rising.points[0].demand);
    expect(declining.points[2].demand).toBeLessThan(declining.points[0].demand);
    expect(reskillPlan(out).priorities[0].gap).toBeGreaterThan(0);
  });
});

describe('pre-mortem', () => {
  it('returns a probability and ranked failure modes', () => {
    const pm = runPremortem(base, { maxAvgUtil: 0.85, maxShortageFte: 3 });
    expect(pm.failureProbability).toBeGreaterThanOrEqual(0);
    expect(pm.failureProbability).toBeLessThanOrEqual(1);
    expect(pm.modes).toHaveLength(3);
    expect(pm.modes[0].shareAsMainCause).toBeGreaterThanOrEqual(pm.modes[2].shareAsMainCause);
  });
});

describe('ledger calibration', () => {
  it('counts hits inside the p10–p90 range', () => {
    const e = (actual: number): LedgerEntry => ({ id: 'x', createdAt: '', statement: '', metric: '', teamId: 'all', targetMonth: '2026-01', predicted: 10, low: 8, high: 12, actual });
    const c = calibration([e(9), e(11), e(20), { ...e(0), actual: undefined }]);
    expect(c.resolved).toBe(3);
    expect(c.hitRate).toBeCloseTo(2 / 3);
  });
});

describe('executive brief', () => {
  const inputs = {
    data,
    proj: base,
    warnings: detectWarnings(data, base),
    radar: scoreProcesses(data.processes, data.teams),
    reskill: reskillPlan(skillOutlook(data.skills, data.asOf, BASELINE)),
    premortem: runPremortem(base, { maxAvgUtil: 0.85, maxShortageFte: 3 }),
  };
  const facts = buildFacts(inputs);

  it('numbers its facts', () => {
    expect(facts[0].id).toBe('F1');
    expect(facts.length).toBeGreaterThan(8);
  });
  it('rule-based writer always produces recommendations', () => {
    const b = rulesBrief(inputs, facts);
    expect(b.recommendations.length).toBeGreaterThanOrEqual(2);
    expect(b.headline.length).toBeGreaterThan(10);
  });
  it('parses fenced JSON and drops invented citations', () => {
    const raw = '```json\n{"headline":"Act now","situation":"s","recommendations":[{"title":"Hire","why":"w","evidence":["F1","F999"],"impact":"i","horizon":"Now"}],"watchlist":["a"]}\n```';
    const b = parseBrief(raw, facts, 'm');
    expect(b.recommendations[0].evidence).toEqual(['F1']);
  });
  it('rejects responses without recommendations', () => {
    expect(() => parseBrief('{"headline":"x"}', facts, 'm')).toThrow();
  });
});

describe('CSV import', () => {
  it('parses the template and maps known teams', () => {
    const { dataset } = parseActualsCsv(CSV_TEMPLATE);
    expect(dataset.actuals).toHaveLength(2);
    expect(dataset.teams[0].id).toBe('tech');
    expect(dataset.asOf).toBe('2026-11');
  });
  it('rejects files missing required columns', () => {
    expect(() => parseActualsCsv('month,team\n2026-01,A')).toThrow(/Missing/);
  });
});
