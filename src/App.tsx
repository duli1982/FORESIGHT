import { useState } from 'react';
import { PRESETS, useApp } from './state';
import { addMonths, fmtMonth } from './engine/util';
import { monthDiff } from './engine/model';
import { geminiLabel, geminiMode } from './ai/gemini';
import CommandView from './views/CommandView';
import WorkforceView from './views/WorkforceView';
import ScenariosView from './views/ScenariosView';
import WarningsView from './views/WarningsView';
import RadarView from './views/RadarView';
import SkillsView from './views/SkillsView';
import PremortemView from './views/PremortemView';
import BriefView from './views/BriefView';
import LedgerView from './views/LedgerView';
import DataView from './views/DataView';
import StoryView from './views/StoryView';

type ViewId = 'command' | 'story' | 'workforce' | 'scenarios' | 'warnings' | 'radar' | 'skills' | 'premortem' | 'brief' | 'ledger' | 'data';

const NAV: { group: string; items: { id: ViewId; label: string; icon: string }[] }[] = [
  { group: 'Command', items: [{ id: 'command', label: 'Command center', icon: '◎' }, { id: 'story', label: 'Story', icon: '❝' }, { id: 'brief', label: 'Executive brief', icon: '✦' }] },
  {
    group: 'Foresight',
    items: [
      { id: 'workforce', label: 'Workforce planning', icon: '◔' },
      { id: 'scenarios', label: 'Scenario simulator', icon: '⇄' },
      { id: 'warnings', label: 'Early warning', icon: '△' },
      { id: 'premortem', label: 'Pre-mortem', icon: '⟲' },
    ],
  },
  { group: 'Transformation', items: [{ id: 'radar', label: 'AI radar', icon: '⌖' }, { id: 'skills', label: 'Future skills', icon: '◇' }] },
  { group: 'Trust', items: [{ id: 'ledger', label: 'Decision ledger', icon: '☰' }, { id: 'data', label: 'Data', icon: '⇪' }] },
];

export default function App() {
  const { data, scenario, setScenario, customScenario, cursor, setCursor, proj, warnings } = useApp();
  const [view, setView] = useState<ViewId>('command');
  const ahead = monthDiff(cursor, data.asOf);
  const maxAhead = proj.months.length;
  const urgent = warnings.filter((w) => w.severity === 'critical' || w.severity === 'serious').length;
  const scenarios = [...PRESETS, customScenario];

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden>
            <circle cx="16" cy="16" r="13" fill="none" stroke="var(--accent)" strokeWidth="2" />
            <circle cx="16" cy="16" r="8" fill="none" stroke="var(--accent)" strokeOpacity="0.45" strokeWidth="1.5" />
            <circle cx="16" cy="16" r="3.2" fill="var(--accent)" />
            <path d="M16 3v4M16 25v4M3 16h4M25 16h4" stroke="var(--accent)" strokeWidth="1.5" />
          </svg>
          <div>
            <div className="brand-name">FORESIGHT</div>
            <div className="brand-sub">Strategic command center</div>
          </div>
        </div>
        {NAV.map((g) => (
          <div key={g.group}>
            <div className="nav-group">{g.group}</div>
            {g.items.map((it) => (
              <button key={it.id} className={`nav-item ${view === it.id ? 'active' : ''}`} onClick={() => setView(it.id)}>
                <span className="nav-icon" aria-hidden>{it.icon}</span>
                {it.label}
                {it.id === 'warnings' && urgent > 0 && <span className="badge">{urgent}</span>}
              </button>
            ))}
          </div>
        ))}
        <div className="rail-foot">
          <div><span className="dot" style={{ background: data.source === 'sample' ? 'var(--warning)' : 'var(--good)' }} />{data.source === 'sample' ? 'Sample data' : 'Your data'} · as of {fmtMonth(data.asOf)}</div>
          <div style={{ marginTop: 4 }}><span className="dot" style={{ background: geminiMode() !== 'off' ? 'var(--good)' : 'var(--text-muted)' }} />{geminiLabel()}</div>
        </div>
      </nav>

      <div className="main">
        <header className="topbar">
          <div>
            <label htmlFor="scenario">Scenario</label>
            <select
              id="scenario"
              className="select"
              value={scenario.id}
              onChange={(e) => setScenario(scenarios.find((s) => s.id === e.target.value) ?? PRESETS[0])}
            >
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="timeslider">
            <label htmlFor="time">Time travel</label>
            <div className="timeslider-row">
              <span className="tiny">Today</span>
              <input
                id="time"
                type="range"
                min={0}
                max={maxAhead}
                value={Math.max(0, Math.min(maxAhead, ahead))}
                onChange={(e) => setCursor(addMonths(data.asOf, Number(e.target.value)))}
                aria-valuetext={fmtMonth(cursor)}
              />
              <span className="tiny">{fmtMonth(proj.months.at(-1)!)}</span>
              <div className="time-readout">
                <b className="num">{fmtMonth(cursor)}</b>
                <span>{ahead <= 0 ? 'latest actuals' : `${ahead} month${ahead === 1 ? '' : 's'} ahead · forecast`}</span>
              </div>
            </div>
          </div>
        </header>

        <main className="content">
          {view === 'command' && <CommandView go={setView} />}
          {view === 'workforce' && <WorkforceView />}
          {view === 'scenarios' && <ScenariosView />}
          {view === 'warnings' && <WarningsView />}
          {view === 'radar' && <RadarView />}
          {view === 'skills' && <SkillsView />}
          {view === 'premortem' && <PremortemView />}
          {view === 'brief' && <BriefView />}
          {view === 'ledger' && <LedgerView />}
          {view === 'data' && <DataView onLoaded={() => setView('story')} />}
          {view === 'story' && <StoryView goData={() => setView('data')} />}
        </main>
      </div>
    </div>
  );
}

export type { ViewId };
