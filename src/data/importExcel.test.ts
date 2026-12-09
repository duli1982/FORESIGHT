import { describe, expect, it } from 'vitest';
import { buildDatasetFromExports, detectKind, sheetToRows, toDate, type Row } from './importExcel';
import { simulate } from '../engine/model';
import { BASELINE } from '../engine/scenarios';
import { detectWarnings } from '../engine/warnings';
import { buildStory, parseStory, storyFacts } from '../engine/story';
import { forecastSeries } from '../engine/forecast';
import { monthRange } from '../engine/util';

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

/** Synthetic requisitions export: 3 years, two sectors, four recruiters (one leaves), data to 20 Jun 2026. */
function requisitions(): Row[] {
  const rows: Row[] = [];
  let id = 0;
  for (const month of monthRange('2023-06', 37)) {
    const [y, m] = month.split('-').map(Number);
    const perSector: [string, number][] = [['LIFE SCIENCE', 10 + (m === 9 ? 6 : 0)], ['HEALTHCARE', 5]];
    for (const [sector, n] of perSector) {
      for (let k = 0; k < n; k++) {
        const approved = utc(y, m, 1 + (k % (month === '2026-06' ? 20 : 28)));
        const closed = new Date(approved.getTime() + (40 + (k % 5) * 10) * 86400000);
        const open = closed > utc(2026, 6, 20);
        const leaver = sector === 'HEALTHCARE' && month < '2025-01';
        rows.push({
          'approved date': approved,
          'mapped business sector': sector,
          'original openings': 1,
          'req status': open ? 'Open' : k % 7 === 0 ? 'Cancelled' : 'Filled',
          'closed date': open ? null : closed,
          'no of hired': open || k % 7 === 0 ? 0 : 1,
          'recruiter full name': sector === 'LIFE SCIENCE' ? (k % 2 ? 'Recruiter A' : 'Recruiter B') : leaver ? 'Recruiter Gone' : 'Recruiter C',
          'sourcer full name': 'Sourcer S',
          'req id': ++id,
        });
      }
    }
  }
  return rows;
}

function hires(): Row[] {
  return monthRange('2024-01', 30).flatMap((month) => {
    const [y, m] = month.split('-').map(Number);
    return Array.from({ length: 4 }, (_, k) => ({
      'hired date': utc(y, m, 10),
      'mapped business sector': 'LIFE SCIENCE',
      'ttf country met/missed': k === 0 ? 'missed TTF country goal > 5%' : 'met',
    }));
  });
}

describe('Excel export import', () => {
  it('finds the header row and recognises both export types', () => {
    const { headers, rows } = sheetToRows([['Report title', null, null], ['Approved Date', 'Mapped Business Sector', 'Original Openings'], [utc(2026, 1, 5), 'HEALTHCARE', 2]]);
    expect(headers).toEqual(['approved date', 'mapped business sector', 'original openings']);
    expect(rows).toHaveLength(1);
    expect(detectKind(headers)).toBe('requisitions');
    expect(detectKind(['hired date', 'mapped business sector', 'ttf country met/missed'])).toBe('hires');
    expect(detectKind(['candidate id', 'activity status'])).toBeNull();
  });

  it('reads Excel serial dates and text dates', () => {
    expect(toDate(46023)?.toISOString().slice(0, 10)).toBe('2026-01-01');
    expect(toDate('2025-03-15')?.getUTCMonth()).toBe(2);
    expect(toDate('n/a')).toBeNull();
  });

  it('builds monthly team actuals and drops the partial last month', () => {
    const { dataset, report } = buildDatasetFromExports(requisitions(), hires());
    expect(report.droppedPartialMonth).toBe('2026-06');
    expect(dataset.asOf).toBe('2026-05');
    expect(dataset.teams.map((t) => t.name)).toEqual(['Healthcare', 'Life Science']);
    expect(report.lastMonth).toBe('2026-05');
    expect(report.firstMonth).toBe('2023-06');

    const ls = dataset.actuals.filter((a) => a.teamId === 'life-science');
    expect(ls.find((a) => a.month === '2025-09')!.requisitions).toBe(16);
    expect(ls.find((a) => a.month === '2025-10')!.requisitions).toBe(10);
    // Two recruiters plus a sourcer shared with Healthcare: between 2 and 3 FTE.
    const fte = ls.at(-1)!.recruiterFte;
    expect(fte).toBeGreaterThan(2);
    expect(fte).toBeLessThan(3);
    // One in four hires missed the goal.
    expect(ls.at(-1)!.slaBreachPct).toBeCloseTo(0.25, 2);
    // Time-to-fill is median approved → closed days of filled reqs (40–80 days here).
    expect(ls.at(-1)!.timeToFill).toBeGreaterThanOrEqual(40);
    expect(ls.at(-1)!.timeToFill).toBeLessThanOrEqual(80);
    // Effort is calibrated so the last 12 months average 80% load.
    expect(report.hoursPerReq).toBeGreaterThan(0);
    // The person who stopped appearing shows up as attrition.
    expect(Math.max(...dataset.actuals.map((a) => a.attritionRate))).toBeGreaterThan(0);
    // Only totals are kept: no names anywhere in the dataset.
    expect(JSON.stringify(dataset)).not.toMatch(/Recruiter|Sourcer/);
  });

  it('flags estimated fields and works without the hires export', () => {
    const { dataset, report } = buildDatasetFromExports(requisitions());
    expect(report.hasHires).toBe(false);
    expect(report.mapping.find((m) => m.field === 'Recruiter FTE')!.estimated).toBe(true);
    expect(report.mapping.find((m) => m.field === 'SLA breach')!.estimated).toBe(true);
    expect(dataset.actuals.every((a) => a.slaBreachPct === 0.05)).toBe(true);
  });

  it('splits recruiters from sourcers and counts who is active, joined and left', () => {
    const { dataset } = buildDatasetFromExports(requisitions(), hires());
    const ls = dataset.actuals.filter((a) => a.teamId === 'life-science').at(-1)!;
    // The shared sourcer is part of the delivery FTE, and less than half of it here.
    expect(ls.sourcerFte).toBeGreaterThan(0);
    expect(ls.sourcerFte!).toBeLessThan(ls.recruiterFte / 2);

    const r = dataset.roster!;
    const rec = r.roles.find((x) => x.role === 'recruiter')!;
    const src = r.roles.find((x) => x.role === 'sourcer')!;
    expect(rec.confirmed).toBe(3); // A, B and C; "Gone" stopped in 2024
    expect(src.confirmed).toBe(1);
    // One sourcer, split across the two sectors: 1 FTE in total.
    expect(Object.values(src.fteByTeam).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
    expect(Object.keys(src.fteByTeam).sort()).toEqual(['healthcare', 'life-science']);
    // Recruiter C replaced "Gone" in Jan 2025: one joiner and one leaver, in the right quarters.
    expect(r.quarters.find((q) => q.quarter === '2025 Q1' && q.role === 'recruiter')!.joined).toBe(1);
    expect(r.quarters.find((q) => q.quarter === '2025 Q1' && q.role === 'recruiter')!.joinedByTeam).toEqual({ healthcare: 1 });
    expect(r.quarters.find((q) => q.quarter === '2024 Q4' && q.role === 'recruiter')!.left).toBe(1);
    expect(JSON.stringify(r)).not.toMatch(/Recruiter|Sourcer S/);
  });

  it('counts a person named as both recruiter and sourcer on a requisition once', () => {
    const rows = requisitions().map((row) => ({ ...row, 'sourcer full name': row['recruiter full name'] }));
    const { dataset } = buildDatasetFromExports(rows);
    expect(dataset.roster!.roles.find((x) => x.role === 'sourcer')!.confirmed).toBe(0);
    expect(dataset.actuals.every((a) => a.sourcerFte === 0)).toBe(true);
  });

  it('rejects an export without usable requisitions', () => {
    expect(() => buildDatasetFromExports([{ 'approved date': null, 'mapped business sector': '' }])).toThrow(/Too few/);
  });

  it('feeds the simulator and the story end to end', () => {
    const { dataset } = buildDatasetFromExports(requisitions(), hires());
    const proj = simulate(dataset, BASELINE, { runs: 60 });
    expect(proj.total.demand[0].p50).toBeGreaterThan(10);
    const story = buildStory(dataset, proj, detectWarnings(dataset, proj));
    expect(story.happened.length).toBeGreaterThanOrEqual(2);
    expect(story.willHappen.length).toBeGreaterThanOrEqual(2);
    expect(story.happened[0]).toMatch(/requisitions opened in the last 12 months/);
    const facts = storyFacts(story, dataset, 'Baseline');
    expect(facts.length).toBeLessThanOrEqual(40);
    expect(facts[0].id).toBe('F1');
  });
});

describe('story narrative parsing', () => {
  const facts = [{ id: 'F1', text: 'a' }, { id: 'F2', text: 'b' }];
  it('keeps real citations and drops invented ones', () => {
    const raw = '```json\n{"headline":"Demand fell","happened":[{"text":"x","evidence":["F1","F99"]}],"willHappen":[{"text":"y","evidence":["F2"]}],"actions":[]}\n```';
    const s = parseStory(raw, facts, 'm');
    expect(s.happened[0].evidence).toEqual(['F1']);
    expect(s.willHappen[0].evidence).toEqual(['F2']);
  });
  it('rejects an incomplete answer', () => {
    expect(() => parseStory('{"headline":"x","happened":[]}', facts, 'm')).toThrow();
  });
});

describe('forecast robustness on real-world series', () => {
  it('follows a step change instead of extrapolating it to zero', () => {
    const ys = [22, 21, 14, 22, 6, 5, 5, 4, 8, 4, 6];
    const fc = forecastSeries(ys, monthRange('2025-08', 11), monthRange('2026-07', 12));
    expect(fc.mean[0]).toBeGreaterThan(4);
    expect(fc.mean[11]).toBeGreaterThan(4);
    expect(fc.mean[11]).toBeLessThan(9);
  });
  it('ignores seasonality that is only noise', () => {
    const noisy = [11, 8, 16, 7, 10, 7, 16, 13, 13, 11, 24, 8, 23, 8, 18, 20, 17, 23, 13, 20, 8, 13, 16, 15, 11, 5, 10, 19, 5, 5, 6, 12, 17, 8, 6, 13];
    const fc = forecastSeries(noisy, monthRange('2023-07', 36), monthRange('2026-07', 12));
    const spread = Math.max(...fc.seasonal) - Math.min(...fc.seasonal);
    expect(spread).toBeLessThan(0.3);
  });
});
