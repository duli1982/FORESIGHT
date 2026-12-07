import { useMemo } from 'react';
import { PRESETS, useApp } from '../state';
import { Card, PageHead } from '../components/common';
import { LineCompare, type LineSeries } from '../components/charts';
import { simulate } from '../engine/model';
import { runPremortem } from '../engine/premortem';
import { describeScenario } from '../engine/scenarios';
import { fmtEur, fmtMonth, fmtNum, fmtPct, sum } from '../engine/util';
import type { Scenario } from '../types';

// Fixed colour per preset (identity follows the scenario, never its rank).
const COLORS: Record<string, string> = {
  baseline: 'var(--series-1)',
  surge: 'var(--series-2)',
  squeeze: 'var(--series-3)',
  'ai-leap': 'var(--series-4)',
  storm: 'var(--series-5)',
  custom: 'var(--text-primary)',
};

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="slider-field">
      <label>{label}</label>
      <output>{fmt(value)}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </div>
  );
}

export default function ScenariosView() {
  const { data, customScenario, setCustomScenario, scenario, setScenario, goal } = useApp();
  const all = useMemo(() => [...PRESETS, customScenario], [customScenario]);
  const projections = useMemo(() => all.map((s) => simulate(data, s, { runs: 250 })), [all, data]);
  const months = projections[0].months;
  const i12 = Math.min(11, months.length - 1);
  const iEnd = months.length - 1;

  const series = (key: 'shortfallFte' | 'utilization'): LineSeries[] =>
    projections.map((p) => ({ id: p.scenario.id, name: p.scenario.name, color: COLORS[p.scenario.id], values: p.total[key].map((b) => b.p50), dashed: p.scenario.id === 'custom' }));

  const set = (patch: Partial<Scenario>) => {
    const next = { ...customScenario, ...patch };
    setCustomScenario(next);
    if (scenario.id === 'custom') setScenario(next);
  };

  return (
    <>
      <PageHead
        title="Scenario simulator"
        intro="Pull the levers and see every module respond: demand, budget, AI adoption speed and attrition flow through the same model as the forecast. Compare your own scenario against five prepared futures."
      />
      <div className="grid g3">
        <Card title="Build your scenario" sub="Changes apply instantly">
          <Slider label="Extra demand growth (per year)" value={customScenario.demandGrowth} min={-0.3} max={0.6} step={0.05} fmt={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`} onChange={(v) => set({ demandGrowth: v })} />
          <Slider label="Headcount budget" value={customScenario.budgetChange} min={-0.3} max={0.3} step={0.05} fmt={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`} onChange={(v) => set({ budgetChange: v })} />
          <Slider label="AI adoption speed" value={customScenario.aiAcceleration} min={0.25} max={3} step={0.25} fmt={(v) => `×${v.toFixed(2)}`} onChange={(v) => set({ aiAcceleration: v })} />
          <Slider label="Extra recruiter attrition (per month)" value={customScenario.attritionShock} min={0} max={0.015} step={0.001} fmt={(v) => `+${(v * 100).toFixed(1)} pp`} onChange={(v) => set({ attritionShock: v })} />
          <p className="small muted" style={{ margin: '4px 0 12px' }}>{describeScenario(customScenario)}</p>
          <button className="btn primary" onClick={() => setScenario(customScenario)} disabled={scenario.id === 'custom'}>
            {scenario.id === 'custom' ? '✓ Active across FORESIGHT' : 'Make this the active scenario'}
          </button>
        </Card>
        <Card title="Recruiter shortfall by scenario" sub="FTE missing in stretched teams (median)" className="span2">
          <LineCompare months={months} series={series('shortfallFte')} format={(v) => v.toFixed(0)} label="Shortfall FTE by scenario" />
        </Card>
      </div>

      <div className="grid g3" style={{ marginTop: 14 }}>
        <Card title="CoE utilisation by scenario" sub="Median" className="span2">
          <LineCompare months={months} series={series('utilization')} format={(v) => fmtPct(v)} refLine={{ value: 0.85, label: 'Sustainable (85%)' }} label="Utilisation by scenario" />
        </Card>
        <Card title="What it means" sub={`At ${fmtMonth(months[i12])}`}>
          {projections.map((p) => {
            const short = p.total.shortfallFte[i12].p50;
            return (
              <div key={p.scenario.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--hairline)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: COLORS[p.scenario.id] }} />
                  <b>{p.scenario.name}</b>
                </div>
                <div className="small muted">{short < 1 ? 'Capacity holds.' : `Needs ~${Math.ceil(short)} more recruiters or equivalent automation.`} {describeScenario(p.scenario)}.</div>
              </div>
            );
          })}
        </Card>
      </div>

      <Card title="Side-by-side" sub="Medians; risk = share of simulated futures that miss the pre-mortem capacity goal">
        <table className="data">
          <thead>
            <tr>
              <th>Scenario</th>
              <th className="r">Utilisation {fmtMonth(months[i12])}</th>
              <th className="r">Shortfall {fmtMonth(months[i12])}</th>
              <th className="r">Shortfall {fmtMonth(months[iEnd])}</th>
              <th className="r">Time-to-fill {fmtMonth(months[i12])}</th>
              <th className="r">AI hours saved (12m)</th>
              <th className="r">Recruiter cost (12m)</th>
              <th className="r">Goal-miss risk</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {projections.map((p) => (
              <tr key={p.scenario.id} style={p.scenario.id === scenario.id ? { background: 'var(--accent-dim)' } : undefined}>
                <td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: COLORS[p.scenario.id], marginRight: 8 }} />{p.scenario.name}</td>
                <td className="r">{fmtPct(p.total.utilization[i12].p50)}</td>
                <td className="r">{p.total.shortfallFte[i12].p50.toFixed(1)} FTE</td>
                <td className="r">{p.total.shortfallFte[iEnd].p50.toFixed(1)} FTE</td>
                <td className="r">{p.total.timeToFill[i12].p50.toFixed(0)}d</td>
                <td className="r">{fmtNum(sum(p.total.aiHoursSaved.slice(0, 12).map((b) => b.p50)))}</td>
                <td className="r">{fmtEur(sum(p.total.cost.slice(0, 12).map((b) => b.p50)))}</td>
                <td className="r">{fmtPct(runPremortem(p, goal).failureProbability)}</td>
                <td className="r">
                  {p.scenario.id === scenario.id ? <span className="tiny">active</span> : <button className="btn" onClick={() => setScenario(p.scenario)}>Activate</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
