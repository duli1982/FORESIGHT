import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state';
import { Card, PageHead, utilSeverity, SeverityIcon } from '../components/common';
import { FanChart } from '../components/charts';
import { PeopleCard } from '../components/PeopleCard';
import { buildStory, parseStory, storyFacts, type StoryNarrative } from '../engine/story';
import { generateBrief, geminiMode } from '../ai/gemini';
import { fanSeries } from './helpers';
import { fmtMonth, fmtPct } from '../engine/util';

type Point = { text: string; evidence: string[] };

export default function StoryView({ goData }: { goData: () => void }) {
  const { data, proj, warnings, teamName } = useApp();
  const story = useMemo(() => buildStory(data, proj, warnings), [data, proj, warnings]);
  const facts = useMemo(() => storyFacts(story, data, proj.scenario.name), [story, data, proj.scenario.name]);
  const [team, setTeam] = useState('all');
  const [narrative, setNarrative] = useState<StoryNarrative | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const hasGemini = geminiMode() !== 'off';

  // A new dataset or scenario makes an earlier narrative stale.
  useEffect(() => {
    abort.current?.abort();
    setNarrative(null);
    setError(null);
  }, [facts]);

  const tell = async () => {
    abort.current?.abort();
    abort.current = new AbortController();
    setLoading(true);
    setError(null);
    try {
      const { text, model } = await generateBrief(facts, abort.current.signal, 'story');
      setNarrative(parseStory(text, facts, model));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(`${(e as Error).message} The computed story below is still accurate.`);
    } finally {
      setLoading(false);
    }
  };

  const series = fanSeries(data, proj, team, 'requisitions');
  const hist = series.history.slice(-24);
  const fc = series.forecast.slice(0, 12);
  const asPoints = (xs: string[]): Point[] => xs.map((text) => ({ text, evidence: [] }));
  const happened = narrative?.happened ?? asPoints(story.happened);
  const willHappen = narrative?.willHappen ?? asPoints(story.willHappen);

  return (
    <>
      <PageHead
        title="Story"
        intro={`What happened in ${fmtMonth(story.periodLast[0])} – ${fmtMonth(story.periodLast[1])}, and what is likely in ${fmtMonth(story.periodNext[0])} – ${fmtMonth(story.periodNext[1])} (${proj.scenario.name} scenario).`}
        right={
          hasGemini ? (
            <button className="btn primary" onClick={tell} disabled={loading}>
              {loading ? 'Gemini is writing…' : narrative ? '↻ Rewrite with Gemini' : '✦ Tell the story with Gemini'}
            </button>
          ) : undefined
        }
      />

      {data.source === 'sample' && (
        <div className="callout" style={{ marginBottom: 14 }}>
          This is the sample CoE. <button className="btn" style={{ marginLeft: 8, padding: '3px 10px' }} onClick={goData}>Drop your own ATS export</button> and this page tells your story instead.
        </div>
      )}
      {error && <div className="callout error" style={{ marginBottom: 14 }}>{error}</div>}

      {narrative && (
        <Card className="hero" title={<span className="tiny">Written by Gemini · {narrative.model} · from the facts below</span>}>
          <div className="brief-headline">{narrative.headline}</div>
        </Card>
      )}

      <div className="grid g2">
        <Card title="What happened" sub={`Last 12 months vs the 12 before · actuals to ${fmtMonth(story.asOf)}`}>
          <Points points={happened} facts={facts} />
        </Card>
        <Card title="What will happen" sub={`Next 12 months · median forecast, ${proj.scenario.name}`}>
          <Points points={willHappen} facts={facts} accent />
        </Card>
      </div>

      {narrative && narrative.actions.length > 0 && (
        <Card title="What to do">
          <Points points={narrative.actions} facts={facts} numbered />
        </Card>
      )}

      <Card
        title="Requisitions: two years back, one year ahead"
        sub="Line: actuals · shaded: likely range of the forecast (10th–90th percentile)"
        right={
          <select className="select" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team">
            <option value="all">Whole CoE</option>
            {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        }
      >
        <FanChart history={hist} forecast={fc} asOf={data.asOf} format={(v) => Math.round(v).toString()} label={`${teamName(team)} requisitions per month`} zero />
      </Card>

      <Card title="Team by team" sub="Last 12 months → next 12 months">
        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead>
              <tr>
                <th>Team</th>
                <th className="r">Reqs, prior year</th>
                <th className="r">Reqs, last 12m</th>
                <th className="r">Reqs, next 12m</th>
                <th className="r">Hires</th>
                <th className="r">Days to fill</th>
                <th className="r">Missed goal</th>
                <th className="r">Recruiter FTE</th>
                <th>Peak load ahead</th>
              </tr>
            </thead>
            <tbody>
              {story.teams.map((t) => {
                const change = t.reqsLast12 > 0 ? t.reqsNext12 / t.reqsLast12 - 1 : null;
                const sev = utilSeverity(t.peakUtilNext12);
                return (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td className="r muted">{t.reqsPrev12 === null ? '–' : Math.round(t.reqsPrev12)}</td>
                    <td className="r">{Math.round(t.reqsLast12)}</td>
                    <td className="r">
                      {Math.round(t.reqsNext12)}
                      {change !== null && <span className="tiny"> ({change >= 0 ? '+' : '−'}{Math.abs(Math.round(change * 100))}%)</span>}
                    </td>
                    <td className="r">{Math.round(t.hiresLast12)}</td>
                    <td className="r">{Math.round(t.ttfLast12)}d{t.ttfPrev12 ? <span className="tiny"> (was {Math.round(t.ttfPrev12)})</span> : null}</td>
                    <td className="r">{fmtPct(t.slaLast12)}</td>
                    <td className="r">{t.fteLast12.toFixed(1)}{t.sourcerFteLast12 !== null && <span className="tiny"> ({t.sourcerFteLast12.toFixed(1)} sourcing)</span>}</td>
                    <td><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><SeverityIcon severity={sev} />{fmtPct(t.peakUtilNext12)} · {fmtMonth(t.peakUtilMonth)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data.meta && (
          <p className="tiny" style={{ marginTop: 10 }}>
            Estimated from the export rather than measured: {data.meta.mapping.filter((m) => m.estimated).map((m) => m.field.toLowerCase()).join(', ')}. See the Data page for how each field was read.
          </p>
        )}
      </Card>

      <PeopleCard data={data} />

      {narrative && (
        <Card title="Evidence" sub="The only facts Gemini was allowed to use">
          {facts.map((f) => (
            <div className="fact" key={f.id}><b>{f.id}</b><span>{f.text}</span></div>
          ))}
        </Card>
      )}
    </>
  );
}

function Points({ points, facts, accent, numbered }: { points: Point[]; facts: { id: string; text: string }[]; accent?: boolean; numbered?: boolean }) {
  return (
    <ul className={`story-points ${accent ? 'future' : ''} ${numbered ? 'numbered' : ''}`}>
      {points.map((p, i) => (
        <li key={i}>
          {numbered && <span className="rec-n">{i + 1}</span>}
          <span>
            {p.text}
            {p.evidence.map((id) => (
              <span key={id} className="cite" style={{ marginLeft: 6 }} title={facts.find((f) => f.id === id)?.text}>{id}</span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
