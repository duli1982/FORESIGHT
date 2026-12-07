/**
 * AI transformation radar: which recruitment processes to automate first.
 *
 * feasibility = 0.5·repeatability + 0.3·data readiness + 0.2·(1 − complexity)
 * annual value = hours/yr × feasibility × not-yet-automated share × hourly cost
 * build cost grows with complexity and poor data; payback = build cost / monthly value.
 */
import type { Process, Team } from '../types';
import { PRODUCTIVE_HOURS } from './ai';

export type Quadrant = 'Quick win' | 'Strategic bet' | 'Fill-in' | 'Deprioritise';

export interface RadarItem {
  process: Process;
  hoursPerYear: number;
  feasibility: number;
  annualValue: number;
  buildCost: number;
  paybackMonths: number;
  fteReleased: number;
  quadrant: Quadrant;
}

export const FEASIBILITY_CUT = 0.65;

export function scoreProcesses(processes: Process[], teams: Team[]): RadarItem[] {
  const items = processes.map((p) => {
    const team = teams.find((t) => t.id === p.teamId);
    const hourlyCost = (team?.costPerFte ?? 5500) / PRODUCTIVE_HOURS;
    const hoursPerYear = (p.monthlyVolume * p.minutesPerUnit * 12) / 60;
    const feasibility = 0.5 * p.repeatability + 0.3 * p.dataReadiness + 0.2 * (1 - p.complexity);
    const automatableHours = hoursPerYear * feasibility * (1 - p.currentAdoption);
    const annualValue = automatableHours * hourlyCost;
    const buildCost = 12000 + 70000 * p.complexity * (1.2 - p.dataReadiness);
    return {
      process: p,
      hoursPerYear,
      feasibility,
      annualValue,
      buildCost,
      paybackMonths: annualValue > 0 ? buildCost / (annualValue / 12) : Infinity,
      fteReleased: automatableHours / (PRODUCTIVE_HOURS * 12),
      quadrant: 'Fill-in' as Quadrant,
    };
  });
  const values = items.map((i) => i.annualValue).sort((a, b) => a - b);
  const medianValue = values[Math.floor(values.length / 2)] ?? 0;
  for (const i of items) {
    const highValue = i.annualValue >= medianValue;
    const feasible = i.feasibility >= FEASIBILITY_CUT;
    i.quadrant = highValue && feasible ? 'Quick win' : highValue ? 'Strategic bet' : feasible ? 'Fill-in' : 'Deprioritise';
  }
  return items.sort((a, b) => b.annualValue - a.annualValue);
}
