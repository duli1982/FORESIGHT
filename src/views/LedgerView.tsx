import { useApp } from '../state';
import { Card, PageHead, Stat } from '../components/common';
import { calibration, SAMPLE_LEDGER } from '../engine/ledger';
import { fmtMonth, fmtPct } from '../engine/util';
import { monthDiff } from '../engine/model';

export default function LedgerView() {
  const { ledger, setLedger, teamName, data } = useApp();
  const cal = calibration(ledger);
  const due = ledger.filter((e) => e.actual === undefined && monthDiff(e.targetMonth, data.asOf) <= 0).length;

  const setActual = (id: string, v: string) =>
    setLedger(ledger.map((e) => (e.id === id ? { ...e, actual: v === '' ? undefined : Number(v) } : e)));
  const setDecision = (id: string, v: string) => setLedger(ledger.map((e) => (e.id === id ? { ...e, decision: v } : e)));
  const remove = (id: string) => setLedger(ledger.filter((e) => e.id !== id));

  const verdict = cal.resolved < 3 ? 'Too few resolved predictions to judge yet.' : cal.hitRate >= 0.7 && cal.hitRate <= 0.9 ? 'Well calibrated: the 80% ranges contain the outcome about as often as they should.' : cal.hitRate > 0.9 ? 'Ranges look too wide: forecasts are safer than they need to be.' : 'Ranges look too narrow: reality lands outside more often than it should.';

  return (
    <>
      <PageHead
        title="Decision ledger"
        intro="Trust is earned, not claimed. Log a forecast from Workforce planning (＋ Ledger), note the decision you took, and enter the actual when the month closes. FORESIGHT scores itself: a good 80% range should contain the outcome about 8 times in 10."
      />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <Stat label="Predictions logged" value={String(ledger.length)} range={`${cal.resolved} resolved · ${due} waiting for an actual`} />
        <Stat label="Inside the 80% range" value={cal.resolved ? fmtPct(cal.hitRate) : '—'} range="target ≈ 80%" />
        <Stat label="Median-forecast error" value={cal.resolved ? fmtPct(cal.mape, 1) : '—'} range="mean absolute % error" />
        <Stat label="Verdict" value={cal.resolved < 3 ? 'Learning' : cal.hitRate >= 0.7 && cal.hitRate <= 0.9 ? 'Calibrated' : 'Adjust'} range={verdict} />
      </div>
      <Card
        title="Predictions"
        sub="Edit the actual and decision cells directly"
        right={ledger.some((e) => e.sample) ? <button className="btn" onClick={() => setLedger(ledger.filter((e) => !e.sample))}>Remove sample entries</button> : <button className="btn" onClick={() => setLedger([...ledger, ...SAMPLE_LEDGER])}>Add sample entries</button>}
      >
        <table className="data">
          <thead>
            <tr>
              <th>Logged</th><th>Prediction</th><th>Team</th><th>For</th><th className="r">Median</th><th className="r">80% range</th>
              <th style={{ width: 110 }}>Actual</th><th>Result</th><th style={{ width: 220 }}>Decision taken</th><th />
            </tr>
          </thead>
          <tbody>
            {ledger.map((e) => {
              const hit = e.actual === undefined ? null : e.actual >= e.low && e.actual <= e.high;
              return (
                <tr key={e.id}>
                  <td className="small muted">{e.createdAt}{e.sample && <span className="fam">sample</span>}</td>
                  <td>{e.statement}</td>
                  <td className="small muted">{teamName(e.teamId)}</td>
                  <td className="small">{fmtMonth(e.targetMonth)}</td>
                  <td className="r">{e.predicted}</td>
                  <td className="r small">{e.low} – {e.high}</td>
                  <td><input className="text num" type="number" step="any" value={e.actual ?? ''} onChange={(ev) => setActual(e.id, ev.target.value)} aria-label={`Actual for ${e.statement}`} /></td>
                  <td className="small">
                    {hit === null ? <span className="tiny">pending</span> : hit ? <span style={{ color: 'var(--delta-good)' }}>✓ in range</span> : <span style={{ color: 'var(--serious)' }}>✗ {e.actual! > e.high ? 'above' : 'below'}</span>}
                  </td>
                  <td><input className="text" value={e.decision ?? ''} placeholder="What did we decide?" onChange={(ev) => setDecision(e.id, ev.target.value)} aria-label={`Decision for ${e.statement}`} /></td>
                  <td><button className="btn" onClick={() => remove(e.id)} aria-label={`Remove ${e.statement}`}>✕</button></td>
                </tr>
              );
            })}
            {ledger.length === 0 && (
              <tr><td colSpan={10} className="muted small">No predictions yet. Open Workforce planning and press ＋ Ledger on any forecast.</td></tr>
            )}
          </tbody>
        </table>
      </Card>
    </>
  );
}
