import { useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead } from '../components/common';
import { PeopleCard } from '../components/PeopleCard';
import { CSV_TEMPLATE } from '../data/importCsv';
import { loadFiles, type LoadResult } from '../data/loadFiles';
import { fmtMonth, fmtPct } from '../engine/util';

type Preview = Extract<LoadResult, { kind: 'excel' }>;

export default function DataView({ onLoaded }: { onLoaded?: () => void }) {
  const { data, setData, teamName } = useApp();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; notes?: string[] } | null>(null);
  const latest = [...data.actuals].sort((a, b) => b.month.localeCompare(a.month) || a.teamId.localeCompare(b.teamId)).slice(0, data.teams.length * 3);

  const hasSourcing = data.actuals.some((a) => a.sourcerFte !== undefined);

  const load = async (files: File[]) => {
    setBusy(true);
    setMsg(null);
    setPreview(null);
    try {
      const res = await loadFiles(files);
      if (res.kind === 'csv') {
        setData(res.dataset);
        setMsg({ ok: true, text: `Loaded ${res.dataset.actuals.length} rows for ${res.dataset.teams.length} teams, as of ${fmtMonth(res.dataset.asOf)}.`, notes: res.warnings });
      } else setPreview(res);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const accept = () => {
    if (!preview) return;
    setData(preview.dataset);
    setPreview(null);
    setMsg({ ok: true, text: `Your data is live: ${preview.dataset.teams.length} teams, ${fmtMonth(preview.report.firstMonth)} – ${fmtMonth(preview.report.lastMonth)}. Every page now runs on it.` });
    onLoaded?.();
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
        intro="FORESIGHT starts on a realistic sample. Drop your own ATS exports (Excel) or a monthly CSV: files are read inside this browser, nothing is uploaded, and only monthly totals per team are kept."
      />
      <div className="grid g2">
        <Card title="Import your data" sub="Excel exports from your ATS, or FORESIGHT's CSV format">
          <div
            className={`drop ${over ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); load([...e.dataTransfer.files]); }}
          >
            {busy ? (
              <p>Reading your files…</p>
            ) : (
              <>
                <p>Drop one or more files here, or</p>
                <label className="btn primary" style={{ marginTop: 10 }}>
                  Choose files
                  <input type="file" multiple accept=".xlsx,.csv,text/csv" hidden onChange={(e) => { load([...(e.target.files ?? [])]); e.target.value = ''; }} />
                </label>
              </>
            )}
          </div>
          {msg && (
            <div className={`callout ${msg.ok ? '' : 'error'}`} style={{ marginTop: 12 }} role="status">
              {msg.text}
              {msg.notes && msg.notes.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{msg.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            </div>
          )}
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={downloadTemplate}>Download CSV template</button>
            {data.source === 'imported' && <button className="btn" onClick={() => { setData(null); setMsg({ ok: true, text: 'Back on the sample dataset.' }); }}>Reset to sample data</button>}
          </div>
        </Card>
        <Card title="What to drop">
          <p className="small" style={{ marginTop: 0 }}><b>Best: your requisitions export</b>, one row per requisition (e.g. <i>new openings trended.xlsx</i>). Needs <code>approved date</code>, <code>mapped business sector</code> and <code>original openings</code>; uses <code>closed date</code>, <code>req status</code>, <code>no of hired</code>, <code>recruiter full name</code>, <code>sourcer full name</code> when present.</p>
          <p className="small"><b>Add: your hires export</b> (e.g. <i>hires by.xlsx</i>) for SLA misses, from <code>hired date</code> and <code>ttf country met/missed</code>. Drop both files together.</p>
          <p className="small muted" style={{ marginBottom: 6 }}>Or a CSV with one row per team per month:</p>
          <pre>{`month,team,requisitions,recruiter_fte    required
hires,time_to_fill,attrition_rate,sla_breach_pct`}</pre>
        </Card>
      </div>

      {preview && <ImportPreview preview={preview} onAccept={accept} onCancel={() => setPreview(null)} />}
      {preview && <PeopleCard data={preview.dataset} />}

      {!preview && <PeopleCard data={data} />}

      {data.meta && !preview && (
        <Card title="How your data was read" sub={data.meta.label}>
          <MappingTable mapping={data.meta.mapping} />
        </Card>
      )}

      <Card title={`Current dataset: ${data.source === 'sample' ? 'sample' : 'yours'}`} sub={`${data.actuals.length} rows · ${data.teams.length} teams · as of ${fmtMonth(data.asOf)} · latest 3 months shown`}>
        <table className="data">
          <thead>
            <tr><th>Month</th><th>Team</th><th className="r">Requisitions</th><th className="r">Hires</th><th className="r">Recruiter FTE</th>{hasSourcing && <th className="r">of which sourcing</th>}<th className="r">Time-to-fill</th><th className="r">Attrition</th><th className="r">SLA breach</th></tr>
          </thead>
          <tbody>
            {latest.map((a) => (
              <tr key={`${a.month}-${a.teamId}`}>
                <td>{fmtMonth(a.month)}</td><td>{teamName(a.teamId)}</td><td className="r">{a.requisitions}</td><td className="r">{a.hires}</td>
                <td className="r">{a.recruiterFte.toFixed(1)}</td>{hasSourcing && <td className="r">{(a.sourcerFte ?? 0).toFixed(1)}</td>}<td className="r">{a.timeToFill.toFixed(0)}d</td><td className="r">{fmtPct(a.attritionRate, 1)}</td><td className="r">{fmtPct(a.slaBreachPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function MappingTable({ mapping }: { mapping: { field: string; source: string; estimated: boolean }[] }) {
  return (
    <table className="data">
      <thead><tr><th>FORESIGHT field</th><th>Taken from</th><th>Quality</th></tr></thead>
      <tbody>
        {mapping.map((m) => (
          <tr key={m.field}>
            <td>{m.field}</td>
            <td className="muted">{m.source}</td>
            <td><span className="pill" style={m.estimated ? { background: 'rgba(251, 179, 21, 0.16)', color: 'var(--warning)' } : { color: 'var(--delta-good)' }}>{m.estimated ? '≈ Estimated' : '✓ Measured'}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ImportPreview({ preview, onAccept, onCancel }: { preview: Preview; onAccept: () => void; onCancel: () => void }) {
  const { report, files } = preview;
  return (
    <Card
      title="Check before using: how FORESIGHT read your export"
      sub={`${report.rowsUsed.toLocaleString()} requisitions · ${fmtMonth(report.firstMonth)} – ${fmtMonth(report.lastMonth)} · ${report.teams.length} teams · ${report.people} recruiters and sourcers`}
      right={
        <div className="btn-row">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn primary" onClick={onAccept}>Use this data</button>
        </div>
      }
    >
      <div className="grid g2">
        <div>
          <h4 style={{ margin: '0 0 6px' }}>Files</h4>
          <table className="data"><tbody>{files.map((f) => <tr key={f.name}><td>{f.name}</td><td className="muted">{f.role}</td></tr>)}</tbody></table>
          <h4 style={{ margin: '16px 0 6px' }}>Fields</h4>
          <MappingTable mapping={report.mapping} />
        </div>
        <div>
          <h4 style={{ margin: '0 0 6px' }}>Teams, last 12 months</h4>
          <table className="data">
            <thead><tr><th>Team</th><th className="r">History</th><th className="r">Reqs / month</th><th className="r">FTE ≈</th><th className="r">Time-to-fill</th><th className="r">SLA missed</th></tr></thead>
            <tbody>
              {report.teams.map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td className="r">{t.months} mo</td>
                  <td className="r">{t.reqsPerMonth.toFixed(1)}</td>
                  <td className="r">{t.fte.toFixed(1)}</td>
                  <td className="r">{Math.round(t.medianTtf)}d</td>
                  <td className="r">{t.slaBreach === null ? '–' : fmtPct(t.slaBreach)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.notes.length > 0 && (
            <div className="callout" style={{ marginTop: 12 }}>
              <ul style={{ margin: 0, paddingLeft: 18 }}>{report.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}
          <p className="tiny" style={{ marginTop: 10 }}>Names are only used to count people. FORESIGHT keeps monthly totals per team, stored in this browser only.</p>
        </div>
      </div>
    </Card>
  );
}
