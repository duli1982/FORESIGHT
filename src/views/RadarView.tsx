import { useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead, Stat } from '../components/common';
import { Scatter } from '../components/charts';
import { FEASIBILITY_CUT } from '../engine/radar';
import { fmtEur, fmtNum, fmtPct, sum } from '../engine/util';

export default function RadarView() {
  const { radar, teamName } = useApp();
  const [selected, setSelected] = useState<string | undefined>();
  const values = radar.map((r) => r.annualValue).sort((a, b) => a - b);
  const medianValue = values[Math.floor(values.length / 2)] ?? 0;
  const quick = radar.filter((r) => r.quadrant === 'Quick win');
  const sel = radar.find((r) => r.process.id === selected);

  return (
    <>
      <PageHead
        title="AI transformation radar"
        intro="Every recurring recruitment process is scored on value (hours × cost, minus what is already automated) and feasibility (repeatable, clean data, low complexity). Top-right is where to start. Bubble size = recruiter capacity released."
      />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <Stat label="Total automation value" value={`${fmtEur(sum(radar.map((r) => r.annualValue)))}/yr`} range={`${radar.length} processes scored`} />
        <Stat label="Capacity released" value={`${sum(radar.map((r) => r.fteReleased)).toFixed(1)} FTE`} range="if every process is automated as scored" />
        <Stat label="Quick wins" value={String(quick.length)} range={`${fmtEur(sum(quick.map((q) => q.annualValue)))}/yr · ${sum(quick.map((q) => q.fteReleased)).toFixed(1)} FTE`} />
        <Stat label="Fastest payback" value={`${Math.min(...radar.map((r) => r.paybackMonths)).toFixed(1)} months`} range={radar.reduce((a, r) => (r.paybackMonths < a.paybackMonths ? r : a)).process.name} />
      </div>

      <div className="grid g3">
        <Card title="Value × feasibility" sub="Click a bubble for details" className="span2">
          <Scatter
            points={radar.map((r) => ({
              id: r.process.id,
              x: r.feasibility,
              y: r.annualValue,
              r: 5 + Math.sqrt(r.fteReleased) * 9,
              label: r.process.name,
              tooltip: (
                <>
                  <div className="tt-title">{r.process.name}</div>
                  <div className="tt-row"><span>Annual value</span><b>{fmtEur(r.annualValue)}</b></div>
                  <div className="tt-row"><span>Feasibility</span><b>{Math.round(r.feasibility * 100)}</b></div>
                  <div className="tt-row"><span>FTE released</span><b>{r.fteReleased.toFixed(1)}</b></div>
                  <div className="tt-row"><span>Payback</span><b>{r.paybackMonths.toFixed(1)} mo</b></div>
                </>
              ),
            }))}
            xLabel="Feasibility score"
            yLabel="Annual value"
            xCut={FEASIBILITY_CUT}
            yCut={medianValue}
            formatY={fmtEur}
            quadrants={['Strategic bet', 'Quick win', 'Deprioritise', 'Fill-in']}
            selected={selected}
            onSelect={setSelected}
          />
        </Card>
        <Card title={sel ? sel.process.name : 'Select a process'} sub={sel ? `${teamName(sel.process.teamId)} · ${sel.quadrant}` : 'Details and business case'}>
          {sel ? (
            <table className="data">
              <tbody>
                <tr><td>Volume</td><td className="r">{fmtNum(sel.process.monthlyVolume)} / month</td></tr>
                <tr><td>Effort per unit</td><td className="r">{sel.process.minutesPerUnit} min</td></tr>
                <tr><td>Hours per year</td><td className="r">{fmtNum(sel.hoursPerYear)}</td></tr>
                <tr><td>Already automated</td><td className="r">{fmtPct(sel.process.currentAdoption)}</td></tr>
                <tr><td>Repeatability</td><td className="r">{fmtPct(sel.process.repeatability)}</td></tr>
                <tr><td>Data readiness</td><td className="r">{fmtPct(sel.process.dataReadiness)}</td></tr>
                <tr><td>Complexity</td><td className="r">{fmtPct(sel.process.complexity)}</td></tr>
                <tr><td><b>Annual value</b></td><td className="r"><b>{fmtEur(sel.annualValue)}</b></td></tr>
                <tr><td>Estimated build cost</td><td className="r">{fmtEur(sel.buildCost)}</td></tr>
                <tr><td><b>Payback</b></td><td className="r"><b>{sel.paybackMonths.toFixed(1)} months</b></td></tr>
                <tr><td>Capacity released</td><td className="r">{sel.fteReleased.toFixed(2)} FTE</td></tr>
              </tbody>
            </table>
          ) : (
            <p className="muted small">The radar ranks where AI pays back fastest. Quick wins should be funded first: they release recruiter capacity exactly where the early warnings say it is needed.</p>
          )}
        </Card>
      </div>

      <Card title="Ranked opportunities" sub="By annual value">
        <table className="data">
          <thead>
            <tr><th>#</th><th>Process</th><th>Team</th><th>Quadrant</th><th className="r">Feasibility</th><th className="r">Annual value</th><th className="r">FTE released</th><th className="r">Build cost</th><th className="r">Payback</th></tr>
          </thead>
          <tbody>
            {radar.map((r, i) => (
              <tr key={r.process.id} onClick={() => setSelected(r.process.id)} style={{ cursor: 'pointer', background: r.process.id === selected ? 'var(--accent-dim)' : undefined }}>
                <td>{i + 1}</td>
                <td>{r.process.name}</td>
                <td className="small muted">{teamName(r.process.teamId)}</td>
                <td><span className="pill" style={r.quadrant === 'Quick win' ? { background: 'var(--accent-dim)', color: 'var(--accent)' } : undefined}>{r.quadrant}</span></td>
                <td className="r">{Math.round(r.feasibility * 100)}</td>
                <td className="r">{fmtEur(r.annualValue)}</td>
                <td className="r">{r.fteReleased.toFixed(1)}</td>
                <td className="r">{fmtEur(r.buildCost)}</td>
                <td className="r">{r.paybackMonths.toFixed(1)} mo</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
