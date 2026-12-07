import { useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead, SeverityIcon, SeverityPill, SEVERITY_LABEL } from '../components/common';
import { Sparkline } from '../components/charts';
import { history } from '../engine/model';
import { fmtPct } from '../engine/util';
import type { Severity } from '../types';

const LEVELS: (Severity | 'all')[] = ['all', 'critical', 'serious', 'warning', 'good'];

export default function WarningsView() {
  const { data, warnings, teamName } = useApp();
  const [level, setLevel] = useState<Severity | 'all'>('all');
  const shown = warnings.filter((w) => level === 'all' || w.severity === level);
  const count = (s: Severity) => warnings.filter((w) => w.severity === s).length;

  return (
    <>
      <PageHead
        title="Early warning system"
        intro="Leading indicators move months before a capacity problem shows up in hiring results. FORESIGHT watches them in your actuals and checks the simulated future for capacity breaches, then says how long you have and what to do."
      />
      <div className="seg" style={{ marginBottom: 14 }}>
        {LEVELS.map((l) => (
          <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>
            {l === 'all' ? `All (${warnings.length})` : `${SEVERITY_LABEL[l]} (${count(l)})`}
          </button>
        ))}
      </div>

      <div className="grid g3">
        <Card title="Signals" sub="Most urgent first" className="span2">
          {shown.map((w) => (
            <div className="warn-item" key={w.id}>
              <SeverityIcon severity={w.severity} />
              <div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <SeverityPill severity={w.severity} />
                  <span className="tiny">{teamName(w.teamId)}</span>
                </div>
                <h4 style={{ marginTop: 6 }}>{w.title}</h4>
                <p className="small muted">{w.detail}</p>
                {w.evidence.length > 0 && <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{w.evidence.map((e) => <li key={e}>{e}</li>)}</ul>}
                <div className="action">→ {w.action}</div>
              </div>
              <div className="lead">
                {w.leadMonths !== null ? (
                  <>
                    <b className="num">{w.leadMonths} mo</b>
                    <span className="tiny">lead time</span>
                  </>
                ) : (
                  <span className="tiny">leading indicator</span>
                )}
                {w.probability !== null && <div className="tiny num" style={{ marginTop: 4 }}>{fmtPct(w.probability)} likely</div>}
              </div>
            </div>
          ))}
        </Card>

        <Card title="Leading indicators" sub="Last 12 months per team">
          <table className="data">
            <thead>
              <tr><th>Team</th><th>Reqs</th><th>Attrition</th><th>Time-to-fill</th></tr>
            </thead>
            <tbody>
              {data.teams.map((t) => {
                const h = history(data, t.id).slice(-12);
                return (
                  <tr key={t.id}>
                    <td className="small">{t.name}</td>
                    <td><Sparkline values={h.map((x) => x.requisitions)} width={60} height={22} /></td>
                    <td><Sparkline values={h.map((x) => x.attritionRate)} width={60} height={22} color="var(--series-2)" /></td>
                    <td><Sparkline values={h.map((x) => x.timeToFill)} width={60} height={22} color="var(--series-5)" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="tiny" style={{ marginTop: 10 }}>
            Thresholds: demand +12% year on year, attrition 1.3× its baseline, time-to-fill rising over 0.6 days a month, SLA breaches above 12%, projected utilisation above 100%.
          </p>
        </Card>
      </div>
    </>
  );
}
