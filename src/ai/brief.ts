/**
 * Executive intelligence. The numbers are always computed by the engine; the language
 * model only turns a numbered list of facts into a leadership brief and must cite fact IDs.
 * Citations that don't match a fact are dropped, so the brief can't invent figures.
 * Without an API key, a rule-based writer produces the same structure from the same facts.
 */
import type { Dataset, Projection } from '../types';
import type { Warning } from '../engine/warnings';
import type { RadarItem } from '../engine/radar';
import type { ReskillPlan } from '../engine/skills';
import type { PremortemResult } from '../engine/premortem';
import { describeScenario } from '../engine/scenarios';
import { fmtEur, fmtMonth, fmtPct, sum } from '../engine/util';

export interface Fact {
  id: string;
  text: string;
}

export interface Recommendation {
  title: string;
  why: string;
  evidence: string[]; // fact IDs
  impact: string;
  horizon: 'Now' | 'Next quarter' | 'This year';
}

export interface Brief {
  headline: string;
  situation: string;
  recommendations: Recommendation[];
  watchlist: string[];
  source: 'gemini' | 'rules';
  model?: string;
}

export interface BriefInputs {
  data: Dataset;
  proj: Projection;
  warnings: Warning[];
  radar: RadarItem[];
  reskill: ReskillPlan;
  premortem: PremortemResult;
}

export function buildFacts({ data, proj, warnings, radar, reskill, premortem }: BriefInputs): Fact[] {
  const facts: string[] = [];
  const t = proj.total;
  const i12 = Math.min(11, t.months.length - 1);
  facts.push(`Scenario: ${proj.scenario.name} (${describeScenario(proj.scenario)}). Data as of ${fmtMonth(data.asOf)}${data.source === 'sample' ? ', sample dataset' : ''}.`);
  facts.push(`CoE demand forecast for the next 12 months: ${Math.round(sum(t.demand.slice(0, 12).map((b) => b.p50)))} requisitions (median).`);
  facts.push(`CoE utilisation in ${fmtMonth(t.months[i12])}: ${fmtPct(t.utilization[i12].p50)} median, range ${fmtPct(t.utilization[i12].p10)}–${fmtPct(t.utilization[i12].p90)}. Sustainable is 85%.`);
  facts.push(`Recruiter shortfall in stretched teams in ${fmtMonth(t.months[i12])}: ${t.shortfallFte[i12].p50.toFixed(1)} FTE median, range ${t.shortfallFte[i12].p10.toFixed(1)}–${t.shortfallFte[i12].p90.toFixed(1)} (net CoE balance ${t.gapFte[i12].p50.toFixed(1)} FTE, but capacity rarely moves freely between teams).`);
  for (const tp of proj.teams) {
    const team = data.teams.find((x) => x.id === tp.teamId);
    facts.push(`${team?.name}: utilisation ${fmtPct(tp.utilization[i12].p50)} and gap ${tp.gapFte[i12].p50.toFixed(1)} FTE in ${fmtMonth(t.months[i12])}; time-to-fill ${tp.timeToFill[i12].p50.toFixed(0)} days.`);
  }
  facts.push(`Weighted time-to-fill in ${fmtMonth(t.months[i12])}: ${t.timeToFill[i12].p50.toFixed(0)} days median.`);
  facts.push(`AI is projected to save ${Math.round(sum(t.aiHoursSaved.slice(0, 12).map((b) => b.p50))).toLocaleString('en-GB')} recruiter hours over the next 12 months.`);
  for (const w of warnings.filter((x) => x.severity !== 'good').slice(0, 5)) {
    facts.push(`[${w.severity.toUpperCase()}] ${w.title}. ${w.detail}`);
  }
  for (const r of radar.filter((x) => x.quadrant === 'Quick win').slice(0, 3)) {
    facts.push(`Automation quick win: ${r.process.name} — ${fmtEur(r.annualValue)}/yr value, ${r.fteReleased.toFixed(1)} FTE released, payback ${r.paybackMonths.toFixed(1)} months.`);
  }
  for (const p of reskill.priorities.slice(0, 3)) {
    facts.push(`Skills gap by end of horizon: ${p.skill.name} short by ${fmtPct(p.gap)} of the workforce.`);
  }
  facts.push(`About ${fmtPct(reskill.redeployable)} of recruiter time currently spent on declining manual skills can be redeployed.`);
  facts.push(`Pre-mortem: ${fmtPct(premortem.failureProbability)} of simulated futures miss the capacity goal; main cause: ${premortem.modes[0]?.label.toLowerCase()} (${fmtPct(premortem.modes[0]?.shareAsMainCause ?? 0)} of failures).`);
  return facts.map((text, i) => ({ id: `F${i + 1}`, text }));
}

export function buildPrompt(facts: Fact[]): { system: string; user: string } {
  const system = [
    'You are the strategy advisor to the head of a recruitment Centre of Excellence.',
    'Write a concise, decisive brief for senior leadership.',
    'Use ONLY the numbered facts provided. Never invent numbers. Every recommendation must cite the fact IDs it relies on.',
    'Prefer actions that change the future over descriptions of the past.',
  ].join(' ');
  const user = [
    'FACTS:',
    ...facts.map((f) => `${f.id}: ${f.text}`),
    '',
    'Return JSON only, with this exact shape:',
    '{"headline": string (max 15 words),',
    ' "situation": string (2-3 sentences),',
    ' "recommendations": [{"title": string, "why": string, "evidence": ["F1",...], "impact": string, "horizon": "Now" | "Next quarter" | "This year"}] (3 to 5 items, most urgent first),',
    ' "watchlist": [string] (2-4 signals leadership should watch monthly)}',
  ].join('\n');
  return { system, user };
}

/** Parse and sanitise a model response into a Brief; throws if it is unusable. */
export function parseBrief(raw: string, facts: Fact[], model: string): Brief {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.');
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  const ids = new Set(facts.map((f) => f.id));
  const horizons = ['Now', 'Next quarter', 'This year'];
  const recs: Recommendation[] = Array.isArray(obj.recommendations)
    ? obj.recommendations.slice(0, 6).map((r: Record<string, unknown>) => ({
        title: String(r.title ?? ''),
        why: String(r.why ?? ''),
        evidence: Array.isArray(r.evidence) ? r.evidence.map(String).filter((id: string) => ids.has(id)) : [],
        impact: String(r.impact ?? ''),
        horizon: (horizons.includes(String(r.horizon)) ? r.horizon : 'Next quarter') as Recommendation['horizon'],
      }))
    : [];
  if (!obj.headline || recs.length === 0) throw new Error('The model response was missing a headline or recommendations.');
  return {
    headline: String(obj.headline),
    situation: String(obj.situation ?? ''),
    recommendations: recs.filter((r) => r.title),
    watchlist: Array.isArray(obj.watchlist) ? obj.watchlist.map(String).slice(0, 5) : [],
    source: 'gemini',
    model,
  };
}

/** Deterministic brief used when no Gemini key is configured or the call fails. */
export function rulesBrief(inputs: BriefInputs, facts: Fact[]): Brief {
  const { proj, warnings, radar, reskill, premortem } = inputs;
  const factId = (needle: string) => facts.find((f) => f.text.includes(needle))?.id;
  const t = proj.total;
  const i12 = Math.min(11, t.months.length - 1);
  const short = t.shortfallFte[i12].p50 >= 1;
  const recs: Recommendation[] = [];

  for (const w of warnings.filter((x) => x.severity === 'critical' || x.severity === 'serious').slice(0, 2)) {
    const teamName = inputs.data.teams.find((tm) => tm.id === w.teamId)?.name ?? 'CoE';
    recs.push({
      title: `${teamName}: ${w.action.split(/[,.(;]/)[0].trim()}`,
      why: w.detail,
      evidence: [factId(w.title)].filter(Boolean) as string[],
      impact: `Defuses a ${w.severity} risk before it shows up in hiring results.`,
      horizon: 'Now',
    });
  }
  const qw = radar.filter((r) => r.quadrant === 'Quick win').slice(0, 2);
  if (qw.length) {
    recs.push({
      title: `Fund automation of ${qw.map((q) => q.process.name).join(' and ')}`,
      why: `Highest-value processes that are also ready to automate; together they release ${sum(qw.map((q) => q.fteReleased)).toFixed(1)} FTE.`,
      evidence: qw.map((q) => factId(q.process.name)).filter(Boolean) as string[],
      impact: `${fmtEur(sum(qw.map((q) => q.annualValue)))} per year`,
      horizon: 'Next quarter',
    });
  }
  if (reskill.priorities.length) {
    const top = reskill.priorities.slice(0, 2);
    recs.push({
      title: `Launch a reskilling track in ${top.map((p) => p.skill.name).join(' and ')}`,
      why: `Demand for these capabilities outgrows supply as AI scales; time freed from manual work (${fmtPct(reskill.redeployable)}) funds it.`,
      evidence: top.map((p) => factId(p.skill.name)).filter(Boolean) as string[],
      impact: 'Closes the largest future capability gaps without new hires',
      horizon: 'This year',
    });
  }
  recs.push({
    title: `Put a trigger on ${premortem.modes[0]?.driver === 'demand' ? 'demand' : premortem.modes[0]?.driver === 'attrition' ? 'recruiter attrition' : 'AI adoption'}`,
    why: premortem.modes[0]?.mitigation ?? '',
    evidence: [factId('Pre-mortem')].filter(Boolean) as string[],
    impact: `Addresses the most likely cause of a missed capacity goal (${fmtPct(premortem.failureProbability)} risk today).`,
    horizon: 'Now',
  });

  return {
    headline: short
      ? `${t.shortfallFte[i12].p50.toFixed(0)} recruiter FTE short in stretched teams — act before ${fmtMonth(t.months[Math.min(5, i12)])}`
      : `Capacity holds through ${fmtMonth(t.months[i12])} — invest the headroom in AI`,
    situation: `Under the ${proj.scenario.name.toLowerCase()} scenario the CoE runs at ${fmtPct(t.utilization[i12].p50)} utilisation by ${fmtMonth(t.months[i12])} (sustainable: 85%). ${warnings.filter((w) => w.severity === 'critical' || w.severity === 'serious').length} serious or critical warnings are open. AI is on track to save ${Math.round(sum(t.aiHoursSaved.slice(0, 12).map((b) => b.p50))).toLocaleString('en-GB')} recruiter hours in the next year.`,
    recommendations: recs.slice(0, 5),
    watchlist: premortem.modes.map((m) => m.watch),
    source: 'rules',
  };
}
