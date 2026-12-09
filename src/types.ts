// Shared domain types for FORESIGHT.
// Months are ISO "YYYY-MM" strings so they sort and compare as text.

export type Month = string;

/** Static description of a recruitment team (one delivery unit of the CoE). */
export interface Team {
  id: string;
  name: string;
  /** Recruiter hours one requisition consumes end to end (sourcing → offer). */
  hoursPerReq: number;
  /** Fully loaded monthly cost of one recruiter FTE (EUR). */
  costPerFte: number;
  /** Time-to-fill (days) the team achieves when it is not overloaded. */
  baseTimeToFill: number;
  /** Share of recruiter hours AI can remove at full adoption (0–1). */
  aiCeiling: number;
}

/** One month of actuals for one team — the shape real exports are imported in. */
export interface MonthlyActual {
  month: Month;
  teamId: string;
  requisitions: number; // requisitions opened that month
  hires: number;
  recruiterFte: number; // whole delivery team (recruiters + sourcers)
  /** Of recruiterFte, the part that is sourcing (only known for imported ATS exports). */
  sourcerFte?: number;
  timeToFill: number; // days
  attritionRate: number; // monthly share of recruiters who left (0–1)
  slaBreachPct: number; // share of reqs breaching SLA (0–1)
}

/** A recurring recruitment process that could be automated. */
export interface Process {
  id: string;
  name: string;
  teamId: string;
  monthlyVolume: number;
  minutesPerUnit: number;
  repeatability: number; // 0–1, how rule-based the work is
  dataReadiness: number; // 0–1, how clean/available the inputs are
  complexity: number; // 0–1, judgement and integration effort
  currentAdoption: number; // 0–1, share already automated
}

/** A capability the CoE needs; supply is today's coverage, demand moves with AI adoption. */
export interface Skill {
  id: string;
  name: string;
  family: 'Rising' | 'Core' | 'Declining';
  supply: number; // 0–1 share of recruiters proficient today
  baseDemand: number; // 0–1 share needed with no further AI adoption
  aiSensitivity: number; // demand change per unit of AI adoption (can be negative)
}

export interface Dataset {
  teams: Team[];
  actuals: MonthlyActual[];
  processes: Process[];
  skills: Skill[];
  /** Last month that has actuals; forecasts start the month after. */
  asOf: Month;
  source: 'sample' | 'imported';
  /** How an imported dataset was derived (shown on the Data and Story pages). */
  meta?: DatasetMeta;
  /** Recruiters vs sourcers, from imported ATS exports. */
  roster?: Roster;
}

export type StaffRole = 'recruiter' | 'sourcer';

/** Who is on the account, derived from who is named on requisitions. Counts only: no names. */
export interface Roster {
  asOf: Month;
  /** "Confirmed active" = named on a requisition approved in this many most recent months. */
  recentMonths: number;
  roles: {
    role: StaffRole;
    /** People whose main role this is and who are named on a requisition open in the as-of month. */
    namedOnOpen: number;
    /** Of those, people with a requisition approved recently: the stricter, likelier count. */
    confirmed: number;
    /** FTE of confirmed people in this role, per team id (each person = 1 FTE, split by open requisitions). */
    fteByTeam: Record<string, number>;
  }[];
  /** Joiners (first requisition) and leavers (no new requisition since) per quarter, by main role. */
  quarters: { quarter: string; role: StaffRole; joined: number; left: number; joinedByTeam: Record<string, number> }[];
  /** People named as recruiter on some requisitions and sourcer on others. */
  bothRoles: number;
}

export interface DatasetMeta {
  label: string;
  mapping: { field: string; source: string; estimated: boolean }[];
  notes: string[];
}

/** Levers a leader can pull in the scenario simulator. */
export interface Scenario {
  id: string;
  name: string;
  /** Extra annual demand growth on top of the trend, e.g. 0.25 = +25 %/yr. */
  demandGrowth: number;
  /** Change in hiring/backfill budget, e.g. -0.15 = 15 % less. */
  budgetChange: number;
  /** Speed of AI adoption vs baseline, 1 = baseline, 2 = twice as fast. */
  aiAcceleration: number;
  /** Extra monthly attrition, e.g. 0.005 = +0.5 pp per month. */
  attritionShock: number;
}

/** Percentile band for one month. */
export interface Band {
  p10: number;
  p50: number;
  p90: number;
}

export interface TeamProjection {
  teamId: string;
  months: Month[];
  demand: Band[]; // requisitions
  workloadHours: Band[];
  capacityHours: Band[];
  fte: Band[];
  gapFte: Band[]; // positive = surplus, negative = shortage (CoE total nets teams against each other)
  shortfallFte: Band[]; // FTE missing in teams that are short (no netting; ≥ 0)
  utilization: Band[];
  timeToFill: Band[];
  cost: Band[]; // monthly recruiter cost
  aiHoursSaved: Band[];
  /** Share of simulation runs with a shortage worse than one FTE, per month. */
  shortageProb: number[];
}

export interface Projection {
  scenario: Scenario;
  months: Month[];
  teams: TeamProjection[];
  total: TeamProjection;
  /** Per-run driver draws and outcomes, used by the pre-mortem. */
  runs: RunRecord[];
}

export interface RunRecord {
  demandZ: number;
  attritionZ: number;
  aiZ: number;
  /** Mean utilisation across all teams over the next 12 months. */
  avgUtil12: number;
  /** Largest monthly shortfall (sum of FTE missing in short teams) over the next 12 months. */
  peakShortfall12: number;
}

export type Severity = 'critical' | 'serious' | 'warning' | 'good';
