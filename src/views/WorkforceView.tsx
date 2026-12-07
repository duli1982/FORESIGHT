import { useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead, SeverityIcon, utilSeverity } from '../components/common';
import { FanChart } from '../components/charts';
import { teamProjection } from '../engine/model';
import { fmtEur, fmtMonth, fmtNum, fmtPct, sum } from '../engine/util';
import { fanSeries } from './helpers';
import type { Band } from '../types';

export default function WorkforceView() {
  const { data, proj, cursor, ledger, setLedger, teamName } = useApp();
  const [team, setTeam] = useState('all');
  const [logged, setLogged] = useState<string | null>(null);
  const i12 = Math.min(11, proj.months.length - 1);
  const logMonth = proj.months.includes(cursor) ? cursor : proj.months[i12];
  const li = proj.months.indexOf(logMonth);

  const log = (metric: string, b: Band, round = 0) => {
    const f = (x: number) => Number(x.toFixed(round));
    setLedger([
      {
        id: `L-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString().slice(0, 10),
        statement: `${teamName(team)} ${metric.toLowerCase()} in ${fmtMonth(logMonth)} (${proj.scenario.name})`,
        metric,
        teamId: team,
        targetMonth: logMonth,
        predicted: f(b.p50),
        low: f(b.p10),
        high: f(b.p90),
      },
      ...ledger,
    ]);
    setLogged(metric);
  };
  const tp = teamProjection(proj, team);
  const LogBtn = ({ metric, b, round }: { metric: string; b: Band; round?: number }) => (
    <button className="btn" title={`Record this forecast for ${fmtMonth(logMonth)} in the decision ledger`} onClick={() => log(metric, b, round)}>
      {logged === metric ? '✓ Logged' : '＋ Ledger'}
    </button>
  );

  return (
    <>
      <PageHead
        title="Predictive workforce planning"
        intro="Demand is forecast from your history (trend + seasonality), turned into recruiter hours net of AI, and compared with capacity as people leave and backfills arrive. Each line is the median of 400 simulated futures; the shaded band holds 80% of them."
      />
      <div className="seg" style={{ marginBottom: 14 }} role="tablist">
        {['all', ...data.teams.map((t) => t.id)].map((id) => (
          <button key={id} className={team === id ? 'on' : ''} onClick={() => { setTeam(id); setLogged(null); }}>{teamName(id)}</button>
        ))}
      </div>

      <div className="grid g2">
        <Card title="Hiring demand" sub="Requisitions opened per month" right={<LogBtn metric="Requisitions" b={tp.demand[li]} />}>
          <FanChart {...fanSeries(data, proj, team, 'requisitions')} asOf={data.asOf} marker={cursor} format={(v) => fmtNum(v)} label="Requisitions" zero />
        </Card>
        <Card title="Utilisation" sub="Recruiter workload ÷ capacity" right={<LogBtn metric="Utilisation" b={tp.utilization[li]} round={3} />}>
          <FanChart {...fanSeries(data, proj, team, 'utilization')} asOf={data.asOf} marker={cursor} format={(v) => fmtPct(v)} refLine={{ value: 0.85, label: 'Sustainable (85%)' }} label="Utilisation" color="var(--series-2)" />
        </Card>
        <Card title={team === 'all' ? 'Net capacity balance' : 'Capacity gap'} sub="FTE vs a sustainable load · below zero = shortage" right={<LogBtn metric="Capacity gap (FTE)" b={tp.gapFte[li]} round={1} />}>
          <FanChart {...fanSeries(data, proj, team, 'gapFte')} asOf={data.asOf} marker={cursor} format={(v) => v.toFixed(0)} refLine={{ value: 0, label: 'Balanced' }} label="Gap (FTE)" color="var(--series-3)" />
          {team === 'all' && <p className="tiny" style={{ marginTop: 6 }}>The CoE total nets teams against each other. Check each team: a surplus in one rarely covers a shortage in another.</p>}
        </Card>
        <Card title="Time-to-fill" sub="Days, weighted by requisitions" right={<LogBtn metric="Time-to-fill (days)" b={tp.timeToFill[li]} round={1} />}>
          <FanChart {...fanSeries(data, proj, team, 'timeToFill')} asOf={data.asOf} marker={cursor} format={(v) => v.toFixed(0)} label="Time-to-fill" color="var(--series-5)" />
        </Card>
      </div>

      <Card title={`Hiring plan by team — ${fmtMonth(proj.months[i12])}`} sub="What each team needs 12 months out (median, 80% range)" className="" >
        <table className="data">
          <thead>
            <tr>
              <th>Team</th><th className="r">Reqs next 12m</th><th className="r">Recruiters today</th><th className="r">Utilisation</th>
              <th className="r">Gap (FTE)</th><th className="r">Shortage risk</th><th className="r">Time-to-fill</th><th className="r">Cost / month</th><th>Recommended move</th>
            </tr>
          </thead>
          <tbody>
            {proj.teams.map((t) => {
              const g = t.gapFte[i12];
              const u = t.utilization[i12];
              const today = data.actuals.filter((a) => a.teamId === t.teamId).at(-1)?.recruiterFte ?? 0;
              const move = g.p50 < -0.5 ? `Hire ${Math.ceil(-g.p50)} recruiter${Math.ceil(-g.p50) > 1 ? 's' : ''} by ${fmtMonth(proj.months[Math.max(0, i12 - 2)])}` : g.p10 < -0.5 ? 'Line up flexible capacity' : g.p50 > 1.5 ? `Lend ${Math.floor(g.p50)} FTE / redeploy` : 'Hold';
              return (
                <tr key={t.teamId}>
                  <td>{teamName(t.teamId)}</td>
                  <td className="r">{fmtNum(sum(t.demand.slice(0, 12).map((b) => b.p50)))}</td>
                  <td className="r">{today.toFixed(1)}</td>
                  <td className="r"><SeverityIcon severity={utilSeverity(u.p50)} /> {fmtPct(u.p50)}</td>
                  <td className="r">{g.p50.toFixed(1)} <span className="tiny">({g.p10.toFixed(1)} – {g.p90.toFixed(1)})</span></td>
                  <td className="r">{fmtPct(t.shortageProb[i12])}</td>
                  <td className="r">{t.timeToFill[i12].p50.toFixed(0)}d</td>
                  <td className="r">{fmtEur(t.cost[i12].p50)}</td>
                  <td>{move}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}
