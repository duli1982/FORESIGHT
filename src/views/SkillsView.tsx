import { useApp } from '../state';
import { Card, PageHead, Stat } from '../components/common';
import { fmtPct } from '../engine/util';

/** Diverging colour: blue = supply exceeds need, grey = balanced, red = shortage. */
function divColor(gap: number): string {
  const t = Math.max(-1, Math.min(1, gap / 0.45));
  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const mid = [56, 56, 56];
  const neg = [51, 140, 237];
  const pos = [235, 98, 99];
  const c = t < 0 ? mix(mid, neg, -t) : mix(mid, pos, t);
  return `rgb(${c.join(',')})`;
}

export default function SkillsView() {
  const { skills, reskill, scenario } = useApp();
  const order = { Rising: 0, Core: 1, Declining: 2 } as const;
  const rows = [...skills].sort((a, b) => order[a.skill.family] - order[b.skill.family] || b.points[2].gap - a.points[2].gap);
  const years = rows[0]?.points.map((p) => p.label) ?? [];
  const adoption = rows[0]?.points.map((p) => p.adoption) ?? [];

  return (
    <>
      <PageHead
        title="Future skills mapping"
        intro={`As AI takes over repeatable work, the capabilities your recruiters need shift. Demand for each skill moves with AI adoption under the "${scenario.name}" scenario; the gap is need minus today's supply, as a share of the workforce.`}
      />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <Stat label="AI adoption by year end" value={adoption.map((a) => fmtPct(a)).join(' → ')} range={years.join(' → ')} />
        <Stat label="Biggest future gap" value={reskill.priorities[0]?.skill.name ?? '—'} range={reskill.priorities[0] ? `${fmtPct(reskill.priorities[0].gap)} of workforce short by ${years.at(-1)}` : undefined} />
        <Stat label="Skills to build" value={String(reskill.priorities.length)} range="rising or core skills with a shortage" />
        <Stat label="Time freed from declining work" value={fmtPct(reskill.redeployable)} range="of recruiters, available to reskill" />
      </div>

      <div className="grid g3">
        <Card title="Skills gap heatmap" sub="Need − supply (share of recruiters)" className="span2" right={<div className="scale"><span>Surplus</span><span className="bar" /><span>Shortage</span></div>}>
          <table className="heat">
            <thead>
              <tr>
                <th>Capability</th>
                <th style={{ textAlign: 'center' }}>Supply today</th>
                {years.map((y) => <th key={y} style={{ textAlign: 'center' }}>Gap Dec {y}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.skill.id}>
                  <td className="name">{o.skill.name}<span className="fam">{o.skill.family}</span></td>
                  <td className="cell" style={{ background: 'var(--surface-2)', color: 'var(--text-primary)' }}>{fmtPct(o.skill.supply)}</td>
                  {o.points.map((p) => (
                    <td
                      key={p.label}
                      className="cell"
                      style={{ background: divColor(p.gap) }}
                      title={`${o.skill.name}, Dec ${p.label}: need ${fmtPct(p.demand)} vs supply ${fmtPct(o.skill.supply)}`}
                    >
                      {p.gap >= 0 ? '+' : '−'}{Math.abs(p.gap * 100).toFixed(0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="tiny" style={{ marginTop: 8 }}>Values are percentage points of the recruiter workforce. Positive (red) means more people need the skill than have it.</p>
        </Card>

        <Card title="Reskilling plan" sub="Largest future shortages first">
          {reskill.priorities.slice(0, 6).map((p, i) => (
            <div key={p.skill.id} className="hbar" style={{ gridTemplateColumns: '1fr 80px 44px' }}>
              <span>{i + 1}. {p.skill.name}</span>
              <span className="track"><span style={{ width: `${Math.min(100, (p.gap / 0.6) * 100)}%`, background: 'var(--div-pos)' }} /></span>
              <span className="num r">{fmtPct(p.gap)}</span>
            </div>
          ))}
          <div className="callout" style={{ marginTop: 12 }}>
            Move people out of <b>manual screening, scheduling and Excel reporting</b> as automation lands, and into the top three skills above.
            Start with recruiters in teams the early warning marks as stable, so the reskilling doesn't eat into stretched capacity.
          </div>
        </Card>
      </div>
    </>
  );
}
