/**
 * App-wide state: the dataset, active scenario, team focus, time-slider position and ledger.
 * Every engine output is derived here with useMemo, so all views stay in sync.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Dataset, Month, Projection, Scenario } from './types';
import { sampleDataset } from './data/sampleData';
import { simulate } from './engine/model';
import { BASELINE, PRESETS } from './engine/scenarios';
import { detectWarnings, type Warning } from './engine/warnings';
import { scoreProcesses, type RadarItem } from './engine/radar';
import { reskillPlan, skillOutlook, type ReskillPlan, type SkillOutlook } from './engine/skills';
import { runPremortem, type PremortemGoal, type PremortemResult } from './engine/premortem';
import { loadLedger, saveLedger, type LedgerEntry } from './engine/ledger';

const DATA_KEY = 'foresight.dataset.v1';

export interface AppState {
  data: Dataset;
  setData: (d: Dataset | null) => void;
  scenario: Scenario;
  setScenario: (s: Scenario) => void;
  customScenario: Scenario;
  setCustomScenario: (s: Scenario) => void;
  cursor: Month;
  setCursor: (m: Month) => void;
  proj: Projection;
  warnings: Warning[];
  radar: RadarItem[];
  skills: SkillOutlook[];
  reskill: ReskillPlan;
  goal: PremortemGoal;
  setGoal: (g: PremortemGoal) => void;
  premortem: PremortemResult;
  ledger: LedgerEntry[];
  setLedger: (l: LedgerEntry[]) => void;
  teamName: (id: string) => string;
}

const Ctx = createContext<AppState | null>(null);

function initialData(): Dataset {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) return JSON.parse(raw) as Dataset;
  } catch {
    /* fall through to sample */
  }
  return sampleDataset();
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setDataRaw] = useState<Dataset>(initialData);
  const [scenario, setScenario] = useState<Scenario>(BASELINE);
  const [customScenario, setCustomScenario] = useState<Scenario>({ ...BASELINE, id: 'custom', name: 'My scenario', demandGrowth: 0.1, aiAcceleration: 1.5 });
  const [cursor, setCursor] = useState<Month>(data.asOf);
  const [goal, setGoal] = useState<PremortemGoal>({ maxAvgUtil: 0.9, maxShortageFte: 15 });
  const [ledger, setLedgerRaw] = useState<LedgerEntry[]>(loadLedger);

  const setData = (d: Dataset | null) => {
    const next = d ?? sampleDataset();
    if (d) localStorage.setItem(DATA_KEY, JSON.stringify(d));
    else localStorage.removeItem(DATA_KEY);
    setDataRaw(next);
    setCursor(next.asOf);
  };
  const setLedger = (l: LedgerEntry[]) => {
    setLedgerRaw(l);
    saveLedger(l);
  };

  const proj = useMemo(() => simulate(data, scenario, { runs: 400 }), [data, scenario]);
  const warnings = useMemo(() => detectWarnings(data, proj), [data, proj]);
  const radar = useMemo(() => scoreProcesses(data.processes, data.teams), [data]);
  const skills = useMemo(() => skillOutlook(data.skills, data.asOf, scenario), [data, scenario]);
  const reskill = useMemo(() => reskillPlan(skills), [skills]);
  const premortem = useMemo(() => runPremortem(proj, goal), [proj, goal]);

  useEffect(() => {
    document.title = `FORESIGHT · ${scenario.name}`;
  }, [scenario]);

  const value: AppState = {
    data, setData, scenario, setScenario, customScenario, setCustomScenario, cursor, setCursor,
    proj, warnings, radar, skills, reskill, goal, setGoal, premortem, ledger, setLedger,
    teamName: (id) => (id === 'all' ? 'Whole CoE' : data.teams.find((t) => t.id === id)?.name ?? id),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}

export { PRESETS };
