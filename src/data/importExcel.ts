/**
 * Import raw ATS exports (Excel) and turn them into FORESIGHT's monthly team actuals.
 *
 * Two export shapes are recognised by their column names:
 *  - Requisitions ("new openings trended"): one row per requisition. Required.
 *      month          ← approved date
 *      team           ← mapped business sector
 *      requisitions   ← original openings, summed by approved month
 *      hires          ← no of hired, summed by closed month
 *      time_to_fill   ← median days approved → closed for filled requisitions, by closed month
 *      recruiter_fte  ← ESTIMATE: every recruiter / sourcer with an open requisition that month counts
 *                       as one FTE, split across teams by their share of open requisitions
 *      attrition_rate ← ESTIMATE: people who stop appearing on any requisition, as a share of
 *                       last month's active people (12-month rolling average, CoE-wide)
 *  - Hires ("hires by"): one row per hire. Optional; adds
 *      sla_breach_pct ← share of hires that missed the country time-to-fill goal, by hired month
 *
 * Everything runs in the browser: names are only used to count people and never leave this module.
 */
import type { Dataset, MonthlyActual, Process, Roster, StaffRole, Team } from '../types';
import { PRODUCTIVE_HOURS, aiAdoption } from '../engine/ai';
import { addMonths, fmtMonth, mean } from '../engine/util';
import { PROCESSES, SKILLS } from './sampleData';

export type Cell = string | number | boolean | Date | null;
export type Row = Record<string, Cell>;
export type ExportKind = 'requisitions' | 'hires';

/** Average CoE load the effort assumption is calibrated to over the last 12 months of history. */
export const CALIBRATION_LOAD = 0.8;
/** Months of history kept: enough for seasonality, short enough to skip an account's ramp-up years. */
export const MAX_HISTORY_MONTHS = 36;
const DEFAULT_ATTRITION = 0.015;
const DEFAULT_SLA = 0.05;
const DEFAULT_COST_PER_FTE = 5600;
const DEFAULT_AI_CEILING = 0.4;

const COLS = {
  requisitions: { approved: 'approved date', sector: 'mapped business sector', openings: 'original openings', status: 'req status', closed: 'closed date', hired: 'no of hired', recruiter: 'recruiter full name', sourcer: 'sourcer full name' },
  hires: { hired: 'hired date', sector: 'mapped business sector', sla: 'ttf country met/missed' },
} as const;

const norm = (h: unknown) => String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Turn a sheet's 2-D array into objects keyed by normalised header. Finds the header row in the first 10 rows. */
export function sheetToRows(sheet: Cell[][]): { headers: string[]; rows: Row[] } {
  let hi = 0;
  for (let i = 0; i < Math.min(10, sheet.length); i++) {
    if (sheet[i].filter((c) => c !== null && c !== '').length > sheet[hi].filter((c) => c !== null && c !== '').length) hi = i;
  }
  const headers = (sheet[hi] ?? []).map(norm);
  const rows = sheet.slice(hi + 1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? null])) as Row);
  return { headers, rows };
}

export function detectKind(headers: string[]): ExportKind | null {
  const has = (cols: Record<string, string>, keys: string[]) => keys.every((k) => headers.includes(cols[k]));
  if (has(COLS.requisitions, ['approved', 'sector', 'openings'])) return 'requisitions';
  if (has(COLS.hires, ['hired', 'sector', 'sla'])) return 'hires';
  return null;
}

/** Excel dates arrive as Date, as a serial number, or as text. Returns a UTC date or null. */
export function toDate(v: Cell): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000));
  if (typeof v === 'string' && v.trim()) {
    const d = new Date(v.trim());
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

const toNum = (v: Cell) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : 0);
const monthOf = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const monthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo, 0, 23, 59, 59));
};
const monthStart = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1));
};
const DAY = 86400000;
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const k = Math.floor(s.length / 2);
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s&/-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

interface Req {
  team: string;
  approved: Date;
  closed: Date | null;
  filled: boolean;
  openings: number;
  hired: number;
  /** Who worked on it. A person named as both recruiter and sourcer counts once, as recruiter. */
  people: { name: string; role: Role }[];
}

export type Role = StaffRole;

/** How one FORESIGHT field was derived, for the preview shown before the data is used. */
export interface FieldMapping {
  field: string;
  source: string;
  estimated: boolean;
}

export interface TeamSummary {
  id: string;
  name: string;
  months: number;
  reqsPerMonth: number;
  fte: number;
  medianTtf: number;
  slaBreach: number | null;
}

export interface ImportReport {
  firstMonth: string;
  lastMonth: string;
  rowsUsed: number;
  rowsSkipped: number;
  people: number;
  droppedPartialMonth: string | null;
  hasHires: boolean;
  hoursPerReq: number;
  mapping: FieldMapping[];
  teams: TeamSummary[];
  notes: string[];
}

function readRequisitions(rows: Row[]): { reqs: Req[]; skipped: number } {
  const c = COLS.requisitions;
  const reqs: Req[] = [];
  let skipped = 0;
  for (const r of rows) {
    const approved = toDate(r[c.approved]);
    const sector = String(r[c.sector] ?? '').trim();
    if (!approved || !sector) {
      skipped++;
      continue;
    }
    const status = String(r[c.status] ?? '').trim().toLowerCase();
    const recruiter = String(r[c.recruiter] ?? '').trim();
    const sourcer = String(r[c.sourcer] ?? '').trim();
    const people: Req['people'] = [];
    if (recruiter) people.push({ name: recruiter, role: 'recruiter' });
    if (sourcer && sourcer !== recruiter) people.push({ name: sourcer, role: 'sourcer' });
    reqs.push({
      team: titleCase(sector),
      approved,
      closed: toDate(r[c.closed]),
      filled: status === 'filled',
      openings: Math.max(1, toNum(r[c.openings])),
      hired: toNum(r[c.hired]),
      people,
    });
  }
  return { reqs, skipped };
}

/** Share of hires that missed the time-to-fill goal, per team and month. */
function readSla(rows: Row[]): Map<string, { missed: number; total: number }> {
  const c = COLS.hires;
  const out = new Map<string, { missed: number; total: number }>();
  for (const r of rows) {
    const hired = toDate(r[c.hired]);
    const sector = String(r[c.sector] ?? '').trim();
    const sla = String(r[c.sla] ?? '').trim().toLowerCase();
    if (!hired || !sector || !sla) continue;
    const key = `${titleCase(sector)}|${monthOf(hired)}`;
    const cur = out.get(key) ?? { missed: 0, total: 0 };
    cur.total++;
    if (sla.startsWith('missed')) cur.missed++;
    out.set(key, cur);
  }
  return out;
}

export function buildDatasetFromExports(requisitionRows: Row[], hireRows?: Row[]): { dataset: Dataset; report: ImportReport } {
  const { reqs, skipped } = readRequisitions(requisitionRows);
  if (reqs.length < 20) throw new Error('Too few usable requisitions: the file needs "approved date" and "mapped business sector" filled in.');

  // ---- Month window: drop a trailing partial month, keep the most recent 36 months.
  const latest = new Date(Math.max(...reqs.flatMap((r) => [r.approved.getTime(), r.closed?.getTime() ?? 0])));
  let lastMonth = monthOf(latest);
  let droppedPartialMonth: string | null = null;
  if (monthEnd(lastMonth).getTime() - latest.getTime() > 2 * DAY) {
    droppedPartialMonth = lastMonth;
    lastMonth = addMonths(lastMonth, -1);
  }
  const firstData = monthOf(new Date(Math.min(...reqs.map((r) => r.approved.getTime()))));
  let firstMonth = addMonths(lastMonth, -(MAX_HISTORY_MONTHS - 1));
  if (firstMonth < firstData) firstMonth = firstData;
  const months: string[] = [];
  for (let m = firstMonth; m <= lastMonth; m = addMonths(m, 1)) months.push(m);

  const teamNames = [...new Set(reqs.map((r) => r.team))].sort();
  const teamStart = new Map(teamNames.map((t) => [t, monthOf(new Date(Math.min(...reqs.filter((r) => r.team === t).map((r) => r.approved.getTime()))))]));

  // ---- Per month: demand, hires, time-to-fill, and who was working on which team.
  type Cellm = { reqs: number; hires: number; ttf: number[]; fte: number; sourcerFte: number };
  const grid = new Map<string, Cellm>();
  const cell = (team: string, m: string) => {
    const k = `${team}|${m}`;
    let v = grid.get(k);
    if (!v) grid.set(k, (v = { reqs: 0, hires: 0, ttf: [], fte: 0, sourcerFte: 0 }));
    return v;
  };
  for (const r of reqs) {
    const am = monthOf(r.approved);
    if (am >= firstMonth && am <= lastMonth) cell(r.team, am).reqs += r.openings;
    if (r.closed) {
      const cm = monthOf(r.closed);
      if (cm >= firstMonth && cm <= lastMonth) {
        const c = cell(r.team, cm);
        c.hires += r.hired;
        if (r.filled) c.ttf.push(Math.max(0, (r.closed.getTime() - r.approved.getTime()) / DAY));
      }
    }
  }

  // People active per month (an open requisition that month). Each person is one FTE, split across
  // role × team by their share of open requisitions. Window starts 12 months early so attrition has a baseline.
  const activeByMonth = new Map<string, Set<string>>();
  const everyone = new Set<string>();
  for (let m = addMonths(firstMonth, -12); m <= lastMonth; m = addMonths(m, 1)) {
    const load = openLoad(reqs, m);
    activeByMonth.set(m, new Set(load.keys()));
    if (m < firstMonth) continue;
    for (const [p, byKey] of load) {
      everyone.add(p);
      const total = [...byKey.values()].reduce((a, b) => a + b, 0);
      for (const [key, n] of byKey) {
        const [role, team] = splitKey(key);
        const c = cell(team, m);
        c.fte += n / total;
        if (role === 'sourcer') c.sourcerFte += n / total;
      }
    }
  }

  // Attrition: active last month, never active again (only judged when ≥ 3 months of data follow).
  const lastSeen = new Map<string, string>();
  for (const [m, ps] of activeByMonth) for (const p of ps) if ((lastSeen.get(p) ?? '') < m) lastSeen.set(p, m);
  const rawAttr = new Map<string, number>();
  for (let m = addMonths(firstMonth, -11); m <= lastMonth; m = addMonths(m, 1)) {
    const prev = activeByMonth.get(addMonths(m, -1));
    if (!prev?.size || addMonths(m, 3) > lastMonth) continue;
    const leavers = [...prev].filter((p) => lastSeen.get(p) === addMonths(m, -1)).length;
    rawAttr.set(m, leavers / prev.size);
  }
  const attrition = (m: string) => {
    const xs: number[] = [];
    for (let k = 0; k < 12; k++) {
      const v = rawAttr.get(addMonths(m, -k));
      if (v !== undefined) xs.push(v);
    }
    return xs.length >= 3 ? mean(xs) : DEFAULT_ATTRITION;
  };

  const sla = hireRows ? readSla(hireRows) : null;

  // ---- Assemble monthly actuals per team (from the team's first month; gaps filled).
  const actuals: MonthlyActual[] = [];
  const summaries: TeamSummary[] = [];
  const notes: string[] = [];
  const teams: Team[] = [];
  for (const name of teamNames) {
    const id = slug(name);
    const start = teamStart.get(name)! > firstMonth ? teamStart.get(name)! : firstMonth;
    const teamMonths = months.filter((m) => m >= start);
    const allTtf = teamMonths.flatMap((m) => grid.get(`${name}|${m}`)?.ttf ?? []);
    const baseTtf = median(allTtf.slice(-60)) || 45;
    let lastTtf = baseTtf;
    const teamSla = sla ? teamMonths.map((m) => sla.get(`${name}|${m}`)).filter(Boolean) : [];
    const avgSla = teamSla.length ? teamSla.reduce((a, s) => a + s!.missed, 0) / teamSla.reduce((a, s) => a + s!.total, 0) : DEFAULT_SLA;
    const rows = teamMonths.map((m) => {
      const c = grid.get(`${name}|${m}`) ?? { reqs: 0, hires: 0, ttf: [], fte: 0, sourcerFte: 0 };
      if (c.ttf.length) lastTtf = median(c.ttf);
      const s = sla?.get(`${name}|${m}`);
      return {
        month: m,
        teamId: id,
        requisitions: c.reqs,
        hires: c.hires,
        recruiterFte: Math.max(0.1, Math.round(c.fte * 10) / 10),
        sourcerFte: Math.round(c.sourcerFte * 10) / 10,
        timeToFill: Math.round(lastTtf * 10) / 10,
        attritionRate: Math.round(attrition(m) * 1000) / 1000,
        slaBreachPct: Math.round((s && s.total >= 3 ? s.missed / s.total : avgSla) * 1000) / 1000,
      } satisfies MonthlyActual;
    });
    actuals.push(...rows);
    teams.push({ id, name, hoursPerReq: 0, costPerFte: DEFAULT_COST_PER_FTE, baseTimeToFill: Math.round(baseTtf), aiCeiling: DEFAULT_AI_CEILING });
    const last12 = rows.slice(-12);
    const sla12 = sla ? last12.map((r) => sla.get(`${name}|${r.month}`)).filter(Boolean) : [];
    summaries.push({
      id,
      name,
      months: rows.length,
      reqsPerMonth: mean(last12.map((r) => r.requisitions)),
      fte: mean(last12.map((r) => r.recruiterFte)),
      medianTtf: median(last12.flatMap((r) => grid.get(`${name}|${r.month}`)?.ttf ?? [])) || baseTtf,
      slaBreach: sla12.length ? sla12.reduce((a, s) => a + s!.missed, 0) / sla12.reduce((a, s) => a + s!.total, 0) : null,
    });
    if (rows.length < 24) notes.push(`${name} has ${rows.length} months of history: its forecast has no seasonal pattern until it reaches 24.`);
  }

  // ---- Effort per requisition: one CoE-wide value, calibrated so the last 12 months average 80% load.
  const asOf = lastMonth;
  const recent = actuals.filter((a) => a.month > addMonths(asOf, -12));
  let effectiveReqs = 0;
  let fteHours = 0;
  for (const a of recent) {
    const team = teams.find((t) => t.id === a.teamId)!;
    effectiveReqs += a.requisitions * (1 - team.aiCeiling * aiAdoption(monthsBetween(a.month, asOf)));
    fteHours += a.recruiterFte * PRODUCTIVE_HOURS;
  }
  const hoursPerReq = Math.round(((CALIBRATION_LOAD * fteHours) / Math.max(1, effectiveReqs)) * 10) / 10;
  for (const t of teams) t.hoursPerReq = hoursPerReq;

  if (droppedPartialMonth) notes.unshift(`${fmtMonth(droppedPartialMonth)} is incomplete in the export, so it was left out; the forecast starts from ${fmtMonth(addMonths(asOf, 1))}.`);
  if (!hireRows) notes.push('Add the hires export to measure SLA misses; until then a 5% default is used.');
  notes.push('AI radar and future skills still use template processes and skills, scaled to your volumes.');

  const report: ImportReport = {
    firstMonth,
    lastMonth,
    rowsUsed: reqs.length,
    rowsSkipped: skipped,
    people: everyone.size,
    droppedPartialMonth,
    hasHires: !!hireRows,
    hoursPerReq,
    teams: summaries,
    notes,
    mapping: [
      { field: 'Month', source: 'approved date', estimated: false },
      { field: 'Team', source: 'mapped business sector', estimated: false },
      { field: 'Requisitions', source: 'original openings, by approved month', estimated: false },
      { field: 'Hires', source: 'no of hired, by closed month', estimated: false },
      { field: 'Time-to-fill', source: 'approved → closed days, filled requisitions', estimated: false },
      { field: 'Recruiter FTE', source: 'recruiters and sourcers with open requisitions, split by share', estimated: true },
      { field: 'Sourcer FTE', source: 'sourcer full name (part of recruiter FTE), same method', estimated: true },
      { field: 'Recruiter attrition', source: 'people who stop appearing on requisitions', estimated: true },
      { field: 'SLA breach', source: hireRows ? 'hires export: ttf country met/missed' : 'not in this export: 5% default', estimated: !hireRows },
      { field: 'Effort per requisition', source: `${hoursPerReq} h, calibrated to ${Math.round(CALIBRATION_LOAD * 100)}% average load`, estimated: true },
    ],
  };

  const roster = buildRoster(reqs, asOf, firstData);
  return {
    dataset: { teams, actuals, processes: scaleProcesses(teams, actuals, asOf), skills: SKILLS, asOf, source: 'imported', roster },
    report,
  };
}

function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (ya - yb) * 12 + (ma - mb);
}

/** Template processes re-assigned to the imported teams, with volumes scaled to the real demand. */
function scaleProcesses(teams: Team[], actuals: MonthlyActual[], asOf: string): Process[] {
  const recent = (id: string) => mean(actuals.filter((a) => a.teamId === id && a.month > addMonths(asOf, -12)).map((a) => a.requisitions));
  const bySize = [...teams].sort((a, b) => recent(b.id) - recent(a.id));
  const total = teams.reduce((s, t) => s + recent(t.id), 0);
  const SAMPLE_REQS_PER_MONTH = 460; // the sample CoE's demand the template volumes were sized for
  const scale = total / SAMPLE_REQS_PER_MONTH;
  return PROCESSES.map((p, i) => ({
    ...p,
    teamId: bySize[i % bySize.length].id,
    monthlyVolume: Math.max(1, Math.round(p.monthlyVolume * scale)),
  }));
}

const splitKey = (k: string) => k.split('|') as [Role, string];

/** Per person: open requisitions in month m, counted per "role|team". */
function openLoad(reqs: Req[], m: string): Map<string, Map<string, number>> {
  const s = monthStart(m).getTime();
  const e = monthEnd(m).getTime();
  const load = new Map<string, Map<string, number>>();
  for (const r of reqs) {
    if (r.approved.getTime() > e || (r.closed && r.closed.getTime() < s)) continue;
    for (const p of r.people) {
      const byKey = load.get(p.name) ?? new Map<string, number>();
      const key = `${p.role}|${r.team}`;
      byKey.set(key, (byKey.get(key) ?? 0) + 1);
      load.set(p.name, byKey);
    }
  }
  return load;
}

const quarterOf = (m: string) => `${m.slice(0, 4)} Q${Math.floor((Number(m.slice(5, 7)) - 1) / 3) + 1}`;
export const ROSTER_RECENT_MONTHS = 3;

/**
 * Who is on the account now, by role and team, and who joined or left per quarter.
 * A person's main role is the one they are named in most often. Names stay inside this function.
 */
export function buildRoster(reqs: Req[], asOf: string, firstData: string): Roster {
  type P = { counts: Record<Role, number>; first: string; last: string; firstTeams: Map<string, number> };
  const people = new Map<string, P>();
  const sorted = [...reqs].sort((a, b) => a.approved.getTime() - b.approved.getTime());
  for (const r of sorted) {
    const m = monthOf(r.approved);
    if (m > asOf) continue;
    for (const p of r.people) {
      let x = people.get(p.name);
      if (!x) people.set(p.name, (x = { counts: { recruiter: 0, sourcer: 0 }, first: m, last: m, firstTeams: new Map() }));
      x.counts[p.role]++;
      x.last = m;
      if (m <= addMonths(x.first, 2)) x.firstTeams.set(r.team, (x.firstTeams.get(r.team) ?? 0) + 1);
    }
  }
  const mainRole = (x: P): Role => (x.counts.sourcer > x.counts.recruiter ? 'sourcer' : 'recruiter');
  const recentFrom = addMonths(asOf, -(ROSTER_RECENT_MONTHS - 1));
  const load = openLoad(reqs, asOf);

  const roles = (['recruiter', 'sourcer'] as Role[]).map((role) => {
    const fteByTeam: Record<string, number> = {};
    let namedOnOpen = 0;
    let confirmed = 0;
    for (const [name, x] of people) {
      if (mainRole(x) === role && load.has(name)) {
        namedOnOpen++;
        if (x.last >= recentFrom) confirmed++;
      }
      // FTE in this role: every confirmed person's open-requisition share in this role, whatever their main role.
      const byKey = load.get(name);
      if (!byKey || x.last < recentFrom) continue;
      const total = [...byKey.values()].reduce((a, b) => a + b, 0);
      for (const [key, n] of byKey) {
        const [r, team] = splitKey(key);
        if (r === role) fteByTeam[slug(team)] = (fteByTeam[slug(team)] ?? 0) + n / total;
      }
    }
    for (const k of Object.keys(fteByTeam)) fteByTeam[k] = Math.round(fteByTeam[k] * 10) / 10;
    return { role, namedOnOpen, confirmed, fteByTeam };
  });

  // Last 8 quarters up to the as-of quarter. Joiners in the first 3 months of data were already there.
  const quarters: Roster['quarters'] = [];
  const qs: string[] = [];
  for (let m = asOf; qs.length < 8; m = addMonths(m, -3)) if (!qs.includes(quarterOf(m))) qs.unshift(quarterOf(m));
  const leaverCutoff = addMonths(asOf, -ROSTER_RECENT_MONTHS); // no new requisition for 3+ months
  for (const q of qs) {
    for (const role of ['recruiter', 'sourcer'] as Role[]) {
      const joinedByTeam: Record<string, number> = {};
      let joined = 0;
      let left = 0;
      for (const x of people.values()) {
        if (mainRole(x) !== role) continue;
        if (quarterOf(x.first) === q && x.first > addMonths(firstData, 2)) {
          joined++;
          const team = [...x.firstTeams.entries()].sort((a, b) => b[1] - a[1])[0][0];
          joinedByTeam[slug(team)] = (joinedByTeam[slug(team)] ?? 0) + 1;
        }
        if (quarterOf(x.last) === q && x.last <= leaverCutoff) left++;
      }
      quarters.push({ quarter: q, role, joined, left, joinedByTeam });
    }
  }
  const bothRoles = [...people.values()].filter((x) => x.counts.recruiter > 0 && x.counts.sourcer > 0).length;
  return { asOf, recentMonths: ROSTER_RECENT_MONTHS, roles, quarters, bothRoles };
}
