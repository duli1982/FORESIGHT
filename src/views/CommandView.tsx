import { useApp } from '../state';
import { Card, SeverityIcon, SeverityPill, Stat, utilSeverity, SEVERITY_COLOR } from '../components/common';
import { FanChart } from '../components/charts';
import { describeScenario } from '../engine/scenarios';
import { monthDiff } from '../engine/model';
import { fmtEur, fmtMonth, fmtNum, fmtPct } from '../engine/util';
import { fanSeries, snapshot } from './helpers';
import type { ViewId } from '../App';

export default function CommandView({ go }: { go: (v: ViewId) => void }) {
  const { data, proj, cursor, scenario, warnings, radar, premortem, teamName } = useApp();
  const now = snapshot(data, proj, 'all', data.asOf);
  const at = snapshot(data, proj, 'all', cursor);
  const ahead = monthDiff(cursor, data.asOf);
  const teamSnaps = data.teams.map((t) => ({ team: t, s: snapshot(data, proj, t.id, cursor) }));
  const over = teamSnaps.filter((t) => t.s.utilization.p50 > 1);
  const strained = teamSnaps.filter((t) => t.s.utilization.p50 > 0.85);
  const active = warnings.filter((w) => w.severity !== 'good' && (w.leadMonths === null || w.leadMonths <= Math.max(ahead, 1) + 2)).slice(0, 4);
  const quickWins = radar.filter((r) => r.quadrant === 'Quick win');
  const util = fanSeries(data, proj, 'all', 'utilization');

  const delta = (a: number, b: number, fmt: (x: number) => string, goodWhenUp: boolean) => {
    if (!at.isForecast) return <span className="tiny">latest actual</span>;
    const d = a - b;
    const good = goodWhenUp ? d >= 0 : d <= 0;
    return <span style={{ color: good ? 'var(--delta-good)' : 'var(--serious)' }}>{d >= 0 ? '▲' : '▼'} {fmt(Math.abs(d))} vs today</span>;
  };
  const range = (b: { p10: number; p90: number }, f: (x: number) => string) => (at.isForecast ? `80% range ${f(b.p10)} – ${f(b.p90)}` : undefined);

  const headline = !at.isForecast
    ? `Today ${strained.length} of ${data.teams.length} teams run above sustainable load${over.length ? `, ${over.length} already over capacity` : ''}.`
    : over.length
      ? `By ${fmtMonth(cursor)}, ${over.map((o) => o.team.name).join(' and ')} ${over.length === 1 ? 'is' : 'are'} over capacity — ${at.shortfallFte.p50.toFixed(0)} recruiter FTE short in stretched teams.`
      : `By ${fmtMonth(cursor)}, every team stays within capacity — the CoE runs at ${fmtPct(at.utilization.p50)}.`;

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="card hero">
        {at.isForecast && <div className="future-banner">◷ You are looking {ahead} month{ahead === 1 ? '' : 's'} into the future · {scenario.name}</div>}
        <div className="hero-time">{at.isForecast ? 'Projected state' : 'Current state'} · {fmtMonth(cursor)}</div>
        <h2>{headline}</h2>
        <p className="muted">
          Scenario: {describeScenario(scenario)}. {premortem.failureProbability > 0.5 ? 'More likely than not' : `${fmtPct(premortem.failureProbability)} chance`} the 12-month capacity goal is missed ·{' '}
          {quickWins.length} automation quick wins worth {fmtEur(quickWins.reduce((a, q) => a + q.annualValue, 0))}/yr are unfunded.
        </p>
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={() => go('brief')}>✦ Generate executive brief</button>
          <button className="btn" onClick={() => go('scenarios')}>Explore scenarios</button>
          <button className="btn" onClick={() => go('premortem')}>Run pre-mortem</button>
        </div>
      </section>

      <div className="grid g5">
        <Stat label="CoE utilisation" value={fmtPct(at.utilization.p50)} range={range(at.utilization, (x) => fmtPct(x))} delta={delta(at.utilization.p50, now.utilization.p50, (x) => `${(x * 100).toFixed(0)} pts`, false)} />
        <Stat label="Recruiter shortfall (stretched teams)" value={`${at.shortfallFte.p50.toFixed(1)} FTE`} range={range(at.shortfallFte, (x) => x.toFixed(1))} delta={delta(at.shortfallFte.p50, now.shortfallFte.p50, (x) => `${x.toFixed(1)} FTE`, false)} />
        <Stat label="Time-to-fill" value={`${at.timeToFill.p50.toFixed(0)} days`} range={range(at.timeToFill, (x) => x.toFixed(0))} delta={delta(at.timeToFill.p50, now.timeToFill.p50, (x) => `${x.toFixed(0)} d`, false)} />
        <Stat label="AI hours saved / month" value={at.isForecast ? fmtNum(at.aiHoursSaved.p50) : '—'} range={range(at.aiHoursSaved, (x) => fmtNum(x))} delta={at.isForecast ? <span className="tiny">≈ {(at.aiHoursSaved.p50 / 130).toFixed(1)} FTE of capacity</span> : <span className="tiny">move the slider to see</span>} />
        <Stat label="Recruiter cost / month" value={fmtEur(at.cost.p50)} range={range(at.cost, fmtEur)} delta={delta(at.cost.p50, now.cost.p50, fmtEur, false)} />
      </div>

      <div className="grid g5">
        {teamSnaps.map(({ team, s }) => {
          const sev = utilSeverity(s.utilization.p50);
          return (
            <div className="team-tile" key={team.id}>
              <div className="t-name"><span>{team.name}</span><SeverityIcon severity={sev} /></div>
              <div className="t-util num">{fmtPct(s.utilization.p50)}</div>
              <div className="meter" title="Utilisation; tick marks the 85% sustainable level">
                <span style={{ width: `${Math.min(100, (s.utilization.p50 / 1.3) * 100)}%`, background: SEVERITY_COLOR[sev] }} />
                <em style={{ left: `${(0.85 / 1.3) * 100}%` }} />
              </div>
              <div className="small muted num">
                {s.gapFte.p50 >= 0 ? `${s.gapFte.p50.toFixed(1)} FTE headroom` : `${(-s.gapFte.p50).toFixed(1)} FTE short`} · TTF {s.timeToFill.p50.toFixed(0)}d
              </div>
              {s.isForecast && <div className="tiny num">Shortage risk {fmtPct(s.shortageProb)}</div>}
            </div>
          );
        })}
      </div>

      <div className="grid g3">
        <Card title="CoE utilisation — past, present and future" sub="Median forecast with 80% range; the teal line is your time-slider position" className="span2">
          <FanChart {...util} asOf={data.asOf} marker={cursor} format={(v) => fmtPct(v)} refLine={{ value: 0.85, label: 'Sustainable (85%)' }} label="Utilisation" />
        </Card>
        <Card title="Early warnings" sub={at.isForecast ? `Live by ${fmtMonth(cursor)}` : 'Live now'} right={<button className="btn" onClick={() => go('warnings')}>All</button>}>
          {active.length === 0 && <p className="muted small">No warnings active for this horizon.</p>}
          {active.map((w) => (
            <div className="warn-item" key={w.id} style={{ gridTemplateColumns: '1fr' }}>
              <div>
                <SeverityPill severity={w.severity} /> <span className="tiny">{teamName(w.teamId)}</span>
                <h4 style={{ marginTop: 6 }}>{w.title}</h4>
                <p className="small muted">{w.detail}</p>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
