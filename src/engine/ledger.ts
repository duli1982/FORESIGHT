/**
 * Decision ledger: every prediction FORESIGHT makes can be logged with its range.
 * When the month arrives, the actual is entered and the ledger scores calibration:
 * a well-calibrated p10–p90 range should contain the actual about 80 % of the time.
 */
import type { Month } from '../types';
import { mean } from './util';

export interface LedgerEntry {
  id: string;
  createdAt: string; // ISO date
  statement: string;
  metric: string;
  teamId: string;
  targetMonth: Month;
  predicted: number; // p50
  low: number; // p10
  high: number; // p90
  decision?: string;
  actual?: number;
  sample?: boolean;
}

export interface Calibration {
  resolved: number;
  hitRate: number; // share of actuals within [low, high]
  mape: number; // mean absolute % error of p50
}

export function calibration(entries: LedgerEntry[]): Calibration {
  const done = entries.filter((e) => typeof e.actual === 'number');
  if (!done.length) return { resolved: 0, hitRate: 0, mape: 0 };
  const hits = done.filter((e) => e.actual! >= e.low && e.actual! <= e.high).length;
  const mape = mean(done.filter((e) => e.actual !== 0).map((e) => Math.abs(e.predicted - e.actual!) / Math.abs(e.actual!)));
  return { resolved: done.length, hitRate: hits / done.length, mape };
}

const KEY = 'foresight.ledger.v1';

export const SAMPLE_LEDGER: LedgerEntry[] = [
  { id: 'L-001', createdAt: '2026-05-04', statement: 'Tech & Digital requisitions in Sep 2026', metric: 'Requisitions', teamId: 'tech', targetMonth: '2026-09', predicted: 74, low: 66, high: 83, decision: 'Kept headcount flat', actual: 79, sample: true },
  { id: 'L-002', createdAt: '2026-05-04', statement: 'Volume & Early Careers requisitions in Sep 2026', metric: 'Requisitions', teamId: 'vol', targetMonth: '2026-09', predicted: 380, low: 345, high: 415, decision: 'Booked 3 campus contractors', actual: 391, sample: true },
  { id: 'L-003', createdAt: '2026-06-10', statement: 'CoE time-to-fill in Oct 2026', metric: 'Time-to-fill (days)', teamId: 'all', targetMonth: '2026-10', predicted: 38, low: 35, high: 41, actual: 42.5, sample: true },
  { id: 'L-004', createdAt: '2026-07-01', statement: 'Corporate Functions requisitions in Oct 2026', metric: 'Requisitions', teamId: 'corp', targetMonth: '2026-10', predicted: 71, low: 63, high: 79, actual: 70, sample: true },
];

export function loadLedger(): LedgerEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LedgerEntry[]) : SAMPLE_LEDGER;
  } catch {
    return SAMPLE_LEDGER;
  }
}

export function saveLedger(entries: LedgerEntry[]): void {
  localStorage.setItem(KEY, JSON.stringify(entries));
}
