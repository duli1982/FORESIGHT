/**
 * Recruiters vs sourcers on the account: who is active now, where they work, and who joined or left.
 * Built from imported ATS exports (Dataset.roster); shows counts only, never names.
 */
import type { Dataset, StaffRole } from '../types';
import { Card } from './common';
import { fmtMonth } from '../engine/util';

const LABEL: Record<StaffRole, string> = { recruiter: 'Recruiters', sourcer: 'Sourcers' };

export function PeopleCard({ data }: { data: Dataset }) {
  const r = data.roster;
  if (!r) return null;
  const teamName = (id: string) => data.teams.find((t) => t.id === id)?.name ?? id;
  const role = (x: StaffRole) => r.roles.find((y) => y.role === x)!;
  const rec = role('recruiter');
  const src = role('sourcer');
  const teamIds = data.teams.map((t) => t.id);
  const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const latestQuarter = r.quarters.at(-1)?.quarter;
  const quarters = [...new Set(r.quarters.map((q) => q.quarter))].reverse();
  const q = (quarter: string, x: StaffRole) => r.quarters.find((y) => y.quarter === quarter && y.role === x)!;
  const joinedText = (o: Record<string, number>) => Object.entries(o).map(([id, n]) => `${n} ${teamName(id)}`).join(', ');

  return (
    <Card title="People on the account" sub={`Recruiters and sourcers, from who is named on requisitions · ${fmtMonth(r.asOf)}`}>
      <div className="grid g3" style={{ marginBottom: 14 }}>
        {[rec, src].map((x) => (
          <div className="team-tile" key={x.role}>
            <div className="t-name">{LABEL[x.role]} active</div>
            <div className="t-util num">{x.confirmed}</div>
            <div className="tiny">{x.namedOnOpen} named on open requisitions; {x.confirmed} also had one approved in the last {r.recentMonths} months · {total(x.fteByTeam).toFixed(1)} FTE</div>
          </div>
        ))}
        <div className="team-tile">
          <div className="t-name">Sourcers per recruiter</div>
          <div className="t-util num">{rec.confirmed ? (src.confirmed / rec.confirmed).toFixed(2) : '–'}</div>
          <div className="tiny">{r.bothRoles} people work in both roles; their time is split by requisition.</div>
        </div>
      </div>

      <div className="grid g2">
        <div>
          <h4 style={{ margin: '0 0 6px' }}>Where they work now (FTE)</h4>
          <table className="data">
            <thead><tr><th>Sector</th><th className="r">Recruiters</th><th className="r">Sourcers</th><th className="r">Sourcing share</th></tr></thead>
            <tbody>
              {teamIds.map((id) => {
                const a = rec.fteByTeam[id] ?? 0;
                const b = src.fteByTeam[id] ?? 0;
                return (
                  <tr key={id}>
                    <td>{teamName(id)}</td>
                    <td className="r">{a.toFixed(1)}</td>
                    <td className="r">{b.toFixed(1)}</td>
                    <td className="r">{a + b > 0 ? `${Math.round((b / (a + b)) * 100)}%` : '–'}</td>
                  </tr>
                );
              })}
              <tr>
                <td><b>Total</b></td>
                <td className="r"><b>{total(rec.fteByTeam).toFixed(1)}</b></td>
                <td className="r"><b>{total(src.fteByTeam).toFixed(1)}</b></td>
                <td className="r"><b>{Math.round((total(src.fteByTeam) / Math.max(0.1, total(rec.fteByTeam) + total(src.fteByTeam))) * 100)}%</b></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <h4 style={{ margin: '0 0 6px' }}>Joined and left, by quarter</h4>
          <table className="data">
            <thead><tr><th>Quarter</th><th className="r">Recruiters +/−</th><th className="r">Sourcers +/−</th><th>Sourcers added in</th></tr></thead>
            <tbody>
              {quarters.map((qq) => {
                const a = q(qq, 'recruiter');
                const b = q(qq, 'sourcer');
                const pending = qq === latestQuarter;
                return (
                  <tr key={qq}>
                    <td>{qq}</td>
                    <td className="r">+{a.joined} / {pending ? '…' : `−${a.left}`}</td>
                    <td className="r">+{b.joined} / {pending ? '…' : `−${b.left}`}</td>
                    <td className="muted small">{joinedText(b.joinedByTeam) || '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="tiny" style={{ marginTop: 8 }}>
            Joined = first requisition; left = no new requisition for {r.recentMonths}+ months, so the latest quarter's leavers (…) aren't known yet.
            People moving to another account count as leavers here.
          </p>
        </div>
      </div>
    </Card>
  );
}
