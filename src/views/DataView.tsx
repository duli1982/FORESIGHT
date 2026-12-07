import { useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead } from '../components/common';
import { CSV_TEMPLATE, parseActualsCsv } from '../data/importCsv';
import { fmtMonth, fmtPct } from '../engine/util';

export default function DataView() {
  const { data, setData, teamName } = useApp();
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; notes?: string[] } | null>(null);
  const latest = [...data.actuals].sort((a, b) => b.month.localeCompare(a.month) || a.teamId.localeCompare(b.teamId)).slice(0, data.teams.length * 3);

  const load = async (file: File) => {
    try {
      const { dataset, warnings } = parseActualsCsv(await file.text());
      setData(dataset);
      setMsg({ ok: true, text: `Loaded ${dataset.actuals.length} rows for ${dataset.teams.length} teams, as of ${fmtMonth(dataset.asOf)}.`, notes: warnings });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'foresight-actuals-template.csv' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHead
        title="Data"
        intro="FORESIGHT starts on a realistic sample. Replace it with your own monthly export (ATS / HRIS / tracker) as CSV — everything recalculates in the browser and nothing is uploaded anywhere."
      />
      <div className="grid g2">
        <Card title="Import your actuals" sub="One row per team per month · 24+ months recommended">
          <div
            className={`drop ${over ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) load(f); }}
          >
            <p>Drop a CSV file here, or</p>
            <label className="btn primary" style={{ marginTop: 10 }}>
              Choose file
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = ''; }} />
            </label>
          </div>
          {msg && (
            <div className={`callout ${msg.ok ? '' : 'error'}`} style={{ marginTop: 12 }}>
              {msg.text}
              {msg.notes && msg.notes.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{msg.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            </div>
          )}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={downloadTemplate}>Download CSV template</button>
            {data.source === 'imported' && <button className="btn" onClick={() => { setData(null); setMsg({ ok: true, text: 'Back on the sample dataset.' }); }}>Reset to sample data</button>}
          </div>
        </Card>
        <Card title="Expected columns">
          <pre>{`month           YYYY-MM            required
team            team name          required
requisitions    opened that month  required
recruiter_fte   recruiter FTE      required
hires           hires that month
time_to_fill    days
attrition_rate  0.015 or 1.5%
sla_breach_pct  0.08 or 8%`}</pre>
          <p className="small muted" style={{ marginTop: 10 }}>
            Team effort and cost assumptions (hours per requisition, cost per FTE, AI ceiling) live in <code>src/data/sampleData.ts</code>; teams with a matching name pick them up automatically.
            Automation processes and skills are edited there too.
          </p>
        </Card>
      </div>

      <Card title={`Current dataset — ${data.source === 'sample' ? 'sample' : 'imported'}`} sub={`${data.actuals.length} rows · ${data.teams.length} teams · as of ${fmtMonth(data.asOf)} · latest 3 months shown`}>
        <table className="data">
          <thead>
            <tr><th>Month</th><th>Team</th><th className="r">Requisitions</th><th className="r">Hires</th><th className="r">Recruiter FTE</th><th className="r">Time-to-fill</th><th className="r">Attrition</th><th className="r">SLA breach</th></tr>
          </thead>
          <tbody>
            {latest.map((a) => (
              <tr key={`${a.month}-${a.teamId}`}>
                <td>{fmtMonth(a.month)}</td><td>{teamName(a.teamId)}</td><td className="r">{a.requisitions}</td><td className="r">{a.hires}</td>
                <td className="r">{a.recruiterFte.toFixed(1)}</td><td className="r">{a.timeToFill.toFixed(0)}d</td><td className="r">{fmtPct(a.attritionRate, 1)}</td><td className="r">{fmtPct(a.slaBreachPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
