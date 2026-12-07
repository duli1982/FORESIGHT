import { useApp } from '../state';
import { Card, PageHead, SeverityPill } from '../components/common';
import { fmtPct } from '../engine/util';

const DRIVER_COLOR = { demand: 'var(--series-1)', attrition: 'var(--series-2)', ai: 'var(--series-3)' } as const;

export default function PremortemView() {
  const { premortem, goal, setGoal, scenario, proj } = useApp();
  const p = premortem.failureProbability;
  const sev = p > 0.6 ? 'critical' : p > 0.35 ? 'serious' : p > 0.15 ? 'warning' : 'good';

  return (
    <>
      <PageHead
        title="Pre-mortem"
        intro="Imagine it is a year from now and the CoE missed its capacity goal. What went wrong? FORESIGHT looks at every simulated future that failed and finds which driver pushed it over — so you know which signals to watch and which fixes to fund now."
      />
      <div className="grid g3">
        <Card title="The goal" sub="Over the next 12 months">
          <div className="slider-field">
            <label>Average CoE utilisation stays below</label>
            <output>{fmtPct(goal.maxAvgUtil)}</output>
            <input type="range" min={0.75} max={1.05} step={0.01} value={goal.maxAvgUtil} onChange={(e) => setGoal({ ...goal, maxAvgUtil: Number(e.target.value) })} aria-label="Maximum average utilisation" />
          </div>
          <div className="slider-field">
            <label>No month has more recruiters missing than</label>
            <output>{goal.maxShortageFte} FTE</output>
            <input type="range" min={2} max={40} step={1} value={goal.maxShortageFte} onChange={(e) => setGoal({ ...goal, maxShortageFte: Number(e.target.value) })} aria-label="Maximum shortfall in FTE" />
          </div>
          <p className="tiny">Scenario: {scenario.name}. Change it in the top bar.</p>
        </Card>

        <Card title="Chance the goal is missed" sub={`${premortem.failingRuns} of ${proj.runs.length} simulated futures fail`}>
          <div style={{ fontSize: 52, fontWeight: 700, letterSpacing: '-0.03em' }} className="num">{fmtPct(p)}</div>
          <SeverityPill severity={sev} />
          <p className="small muted" style={{ marginTop: 10 }}>
            {p < 0.15 ? 'The plan is robust to most futures. Keep the watch signals on.' : p < 0.5 ? 'A real risk. Fund at least one mitigation below before it compounds.' : 'More likely to fail than succeed under this scenario. Act on the top cause now.'}
          </p>
        </Card>

        <Card title="Why it fails" sub="Share of failing futures where each driver was the main cause">
          {premortem.modes.map((m) => (
            <div className="hbar" key={m.driver} style={{ gridTemplateColumns: '1fr 90px 44px' }}>
              <span className="small">{m.label}</span>
              <span className="track"><span style={{ width: `${m.shareAsMainCause * 100}%`, background: DRIVER_COLOR[m.driver] }} /></span>
              <span className="num small">{fmtPct(m.shareAsMainCause)}</span>
            </div>
          ))}
          {premortem.failingRuns === 0 && <p className="small muted">No simulated future fails this goal.</p>}
        </Card>
      </div>

      <div className="grid g3" style={{ marginTop: 14 }}>
        {premortem.modes.map((m, i) => (
          <Card key={m.driver} title={`${i + 1}. ${m.label}`} sub={`Main cause in ${fmtPct(m.shareAsMainCause)} of failures · pushed ${m.push.toFixed(1)}σ on average`}>
            <p className="small" style={{ marginBottom: 8 }}><b>Watch:</b> <span className="muted">{m.watch}</span></p>
            <div className="action" style={{ fontSize: 12.5, background: 'var(--surface-2)', padding: '6px 10px', borderRadius: 6, borderLeft: '2px solid var(--accent)' }}>→ {m.mitigation}</div>
          </Card>
        ))}
      </div>
    </>
  );
}
