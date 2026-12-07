/**
 * Pre-mortem: assume the goal failed, then ask the simulation why.
 *
 * Goal: keep the CoE's average utilisation over the next 12 months at or below a target
 * and never have more than a set number of FTE missing across teams that are short. Among the simulated futures that fail,
 * we compare how far each driver was pushed (z-scores) — the drivers pushed furthest in the
 * failing runs are the most likely causes, so they are the signals to watch.
 */
import type { Projection } from '../types';
import { mean } from './util';

export interface PremortemGoal {
  maxAvgUtil: number;
  maxShortageFte: number;
}

export interface FailureMode {
  driver: 'demand' | 'attrition' | 'ai';
  label: string;
  /** Mean z-score of this driver in failing runs (in the "bad" direction). */
  push: number;
  /** Share of failing runs where this driver was the most extreme. */
  shareAsMainCause: number;
  watch: string;
  mitigation: string;
}

export interface PremortemResult {
  failureProbability: number;
  failingRuns: number;
  modes: FailureMode[];
}

const META: Record<FailureMode['driver'], Omit<FailureMode, 'push' | 'shareAsMainCause' | 'driver'>> = {
  demand: {
    label: 'Hiring demand comes in above forecast',
    watch: 'Requisitions opened per month vs forecast p50 — act if two months in a row land above p90.',
    mitigation: 'Pre-approve a flexible capacity pool (RPO / contractors) that can start within 4 weeks.',
  },
  attrition: {
    label: 'Recruiters leave faster than we backfill',
    watch: 'Monthly recruiter attrition and notice periods filed — act above 1.8% per month.',
    mitigation: 'Approve backfills at resignation, not at exit; run stay interviews in stretched teams.',
  },
  ai: {
    label: 'AI adoption lands slower than planned',
    watch: 'Share of screening and scheduling volume handled by automation vs the adoption curve.',
    mitigation: 'Fund the top two Quick Wins on the AI Radar now and name an adoption owner per team.',
  },
};

export function runPremortem(proj: Projection, goal: PremortemGoal): PremortemResult {
  const failing = proj.runs.filter((r) => r.avgUtil12 > goal.maxAvgUtil || r.peakShortfall12 > goal.maxShortageFte);
  const bad = (r: (typeof failing)[number]) => ({ demand: r.demandZ, attrition: r.attritionZ, ai: -r.aiZ });

  const counts = { demand: 0, attrition: 0, ai: 0 };
  for (const r of failing) {
    const b = bad(r);
    const main = (Object.keys(b) as FailureMode['driver'][]).reduce((a, k) => (b[k] > b[a] ? k : a), 'demand');
    counts[main]++;
  }

  const modes = (['demand', 'attrition', 'ai'] as const)
    .map((driver) => ({
      driver,
      ...META[driver],
      push: failing.length ? mean(failing.map((r) => bad(r)[driver])) : 0,
      shareAsMainCause: failing.length ? counts[driver] / failing.length : 0,
    }))
    .sort((a, b) => b.shareAsMainCause - a.shareAsMainCause);

  return { failureProbability: proj.runs.length ? failing.length / proj.runs.length : 0, failingRuns: failing.length, modes };
}
