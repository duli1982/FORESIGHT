/**
 * CSV import for real monthly actuals. Expected header (order free, case-insensitive):
 *   month,team,requisitions,hires,recruiter_fte,time_to_fill,attrition_rate,sla_breach_pct
 * month is YYYY-MM; rates are 0–1 (or percentages like "1.5%").
 * Teams not in the sample get default parameters that can be tuned in src/data/sampleData.ts.
 */
import type { Dataset, MonthlyActual, Team } from '../types';
import { PROCESSES, SKILLS, TEAMS } from './sampleData';

export const CSV_TEMPLATE = [
  'month,team,requisitions,hires,recruiter_fte,time_to_fill,attrition_rate,sla_breach_pct',
  '2026-10,Tech & Digital,79,68,20.5,55,0.024,0.11',
  '2026-11,Tech & Digital,74,63,20.6,57,0.026,0.13',
].join('\n');

const REQUIRED = ['month', 'team', 'requisitions', 'recruiter_fte'] as const;

function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if ((c === ',' || c === ';') && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

function num(v: string | undefined, fallback = 0): number {
  if (v === undefined || v === '') return fallback;
  const pct = v.endsWith('%');
  const n = Number(v.replace('%', '').replace(/\s/g, ''));
  if (Number.isNaN(n)) return fallback;
  return pct ? n / 100 : n;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function parseActualsCsv(text: string): { dataset: Dataset; warnings: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('The file has no data rows.');
  const header = parseLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const missing = REQUIRED.filter((r) => !header.includes(r));
  if (missing.length) throw new Error(`Missing column(s): ${missing.join(', ')}.`);
  const col = (row: string[], name: string) => row[header.indexOf(name)];

  const warnings: string[] = [];
  const teams = new Map<string, Team>();
  const actuals: MonthlyActual[] = [];

  lines.slice(1).forEach((line, i) => {
    const row = parseLine(line);
    const month = col(row, 'month');
    const teamName = col(row, 'team');
    if (!/^\d{4}-\d{2}$/.test(month ?? '')) {
      warnings.push(`Row ${i + 2}: month "${month}" is not YYYY-MM — skipped.`);
      return;
    }
    if (!teamName) {
      warnings.push(`Row ${i + 2}: no team — skipped.`);
      return;
    }
    const known = TEAMS.find((t) => t.name.toLowerCase() === teamName.toLowerCase() || t.id === teamName.toLowerCase());
    const id = known?.id ?? slug(teamName);
    if (!teams.has(id)) {
      teams.set(id, known ?? { id, name: teamName, hoursPerReq: 30, costPerFte: 5600, baseTimeToFill: 40, aiCeiling: 0.4 });
      if (!known) warnings.push(`Team "${teamName}" is new: using default effort and cost assumptions.`);
    }
    const requisitions = num(col(row, 'requisitions'));
    actuals.push({
      month,
      teamId: id,
      requisitions,
      hires: num(col(row, 'hires'), Math.round(requisitions * 0.85)),
      recruiterFte: num(col(row, 'recruiter_fte'), 1),
      timeToFill: num(col(row, 'time_to_fill'), 40),
      attritionRate: num(col(row, 'attrition_rate'), 0.015),
      slaBreachPct: num(col(row, 'sla_breach_pct'), 0.05),
    });
  });

  if (!actuals.length) throw new Error('No valid rows found.');
  const asOf = actuals.map((a) => a.month).sort().at(-1)!;
  for (const t of teams.values()) {
    const n = actuals.filter((a) => a.teamId === t.id).length;
    if (n < 24) warnings.push(`${t.name}: ${n} months of history — seasonality needs 24; the forecast treats it as non-seasonal.`);
  }
  return {
    dataset: { teams: [...teams.values()], actuals, processes: PROCESSES.filter((p) => teams.has(p.teamId)), skills: SKILLS, asOf, source: 'imported' },
    warnings,
  };
}
