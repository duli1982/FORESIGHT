import { useMemo, useRef, useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead } from '../components/common';
import { buildFacts, buildPrompt, parseBrief, rulesBrief, type Brief } from '../ai/brief';
import { generate, geminiConfigured, GEMINI_MODEL } from '../ai/gemini';

function briefAsText(b: Brief, facts: { id: string; text: string }[]): string {
  return [
    b.headline,
    '',
    b.situation,
    '',
    'RECOMMENDATIONS',
    ...b.recommendations.map((r, i) => `${i + 1}. ${r.title} [${r.horizon}]\n   ${r.why}\n   Impact: ${r.impact}${r.evidence.length ? `\n   Evidence: ${r.evidence.map((id) => facts.find((f) => f.id === id)?.text).join(' | ')}` : ''}`),
    '',
    'WATCH MONTHLY',
    ...b.watchlist.map((w) => `- ${w}`),
  ].join('\n');
}

export default function BriefView() {
  const { data, proj, warnings, radar, reskill, premortem } = useApp();
  const inputs = { data, proj, warnings, radar, reskill, premortem };
  const facts = useMemo(() => buildFacts(inputs), [data, proj, warnings, radar, reskill, premortem]); // eslint-disable-line react-hooks/exhaustive-deps
  const [brief, setBrief] = useState<Brief>(() => rulesBrief(inputs, buildFacts(inputs)));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const hasKey = geminiConfigured();

  const run = async () => {
    setError(null);
    setCopied(false);
    if (!hasKey) {
      setBrief(rulesBrief(inputs, facts));
      return;
    }
    abort.current?.abort();
    abort.current = new AbortController();
    setLoading(true);
    try {
      const { system, user } = buildPrompt(facts);
      const raw = await generate(system, user, { json: true, signal: abort.current.signal });
      setBrief(parseBrief(raw, facts, GEMINI_MODEL));
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError(`${(e as Error).message} Showing the rule-based brief instead.`);
      setBrief(rulesBrief(inputs, facts));
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(briefAsText(brief, facts));
    setCopied(true);
  };

  return (
    <>
      <PageHead
        title="Executive intelligence"
        intro="The numbers come from the model; the language model only writes them up for leadership. Every recommendation cites the facts it rests on, and invented citations are removed."
        right={
          <div className="btn-row">
            <button className="btn" onClick={copy}>{copied ? '✓ Copied' : 'Copy as text'}</button>
            <button className="btn primary" onClick={run} disabled={loading}>
              {loading ? 'Gemini is writing…' : hasKey ? '✦ Generate with Gemini' : '↻ Regenerate (rule-based)'}
            </button>
          </div>
        }
      />
      {!hasKey && (
        <div className="callout" style={{ marginBottom: 14 }}>
          No Gemini key yet, so this brief comes from the built-in rule-based writer. Add your key in <code>.env</code> (<code>VITE_GEMINI_API_KEY=…</code>) or in <code>src/config.ts</code>, restart <code>npm run dev</code>, and this button writes the brief with Gemini.
        </div>
      )}
      {error && <div className="callout error" style={{ marginBottom: 14 }}>{error}</div>}

      <div className="grid g3">
        <Card className="span2" title={<span className="tiny">{brief.source === 'gemini' ? `Written by Gemini · ${brief.model}` : 'Rule-based brief'} · {proj.scenario.name}</span>}>
          <div className="brief-headline">{brief.headline}</div>
          <p className="muted" style={{ margin: '8px 0 14px' }}>{brief.situation}</p>
          {brief.recommendations.map((r, i) => (
            <div className="rec" key={i}>
              <div className="rec-n">{i + 1}</div>
              <div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <h4 style={{ fontSize: 15 }}>{r.title}</h4>
                  <span className="pill">{r.horizon}</span>
                </div>
                <p className="small muted" style={{ marginTop: 4 }}>{r.why}</p>
                <p className="small" style={{ marginTop: 4 }}><b>Impact:</b> {r.impact}</p>
                <div style={{ marginTop: 6 }}>
                  {r.evidence.map((id) => (
                    <span key={id} className="cite" title={facts.find((f) => f.id === id)?.text}>{id}</span>
                  ))}
                </div>
              </div>
            </div>
          ))}
          {brief.watchlist.length > 0 && (
            <div style={{ borderTop: '1px solid var(--hairline)', paddingTop: 12 }}>
              <h4 style={{ fontSize: 13, marginBottom: 6 }}>Watch monthly</h4>
              <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{brief.watchlist.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
        </Card>
        <Card title="Evidence" sub="The only facts the brief may use">
          {facts.map((f) => (
            <div className="fact" key={f.id}><b>{f.id}</b><span>{f.text}</span></div>
          ))}
        </Card>
      </div>
    </>
  );
}
