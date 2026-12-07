/**
 * Early warning system. Two kinds of signal:
 *  - Leading indicators in the actuals (demand acceleration, attrition spike, time-to-fill drift, SLA breaches)
 *    that typically move 2–6 months before a capacity problem shows.
 *  - Forward signals from the simulation (when a team is projected to cross its capacity, and how likely).
 */
import type { Dataset, Projection, Severity } from '../types';
import { SUSTAINABLE_UTIL } from './ai';
import { actualsFor } from './model';
import { fmtMonth, fmtPct, linearFit, mean, sum } from './util';

export interface Warning {
  id: string;
  teamId: string;
  severity: Severity;
  title: string;
  detail: string;
  /** Months until the problem is expected to bite, when known. */
  leadMonths: number | null;
  probability: number | null;
  evidence: string[];
  action: string;
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, serious: 1, warning: 2, good: 3 };

export function detectWarnings(data: Dataset, proj: Projection): Warning[] {
  const out: Warning[] = [];

  for (const team of data.teams) {
    const hist = actualsFor(data, team.id);
    const tp = proj.teams.find((t) => t.teamId === team.id);
    if (!tp || hist.length < 6) continue;
    const before = out.length;

    // 1. Forward: projected capacity breach.
    const breachIdx = tp.utilization.findIndex((u) => u.p50 > 1);
    const strainIdx = tp.utilization.findIndex((u) => u.p50 > SUSTAINABLE_UTIL + 0.07);
    const probNext6 = Math.max(...tp.shortageProb.slice(0, 6));
    if (breachIdx >= 0 && breachIdx < 12) {
      const lead = breachIdx + 1;
      const shortfall = -tp.gapFte[breachIdx].p50;
      // Seasonal peak: utilisation drops back to a sustainable level within 3 months of the breach.
      const seasonal = tp.utilization.slice(breachIdx + 1, breachIdx + 4).some((u) => u.p50 < SUSTAINABLE_UTIL);
      out.push({
        id: `${team.id}-breach`,
        teamId: team.id,
        severity: lead <= 3 ? 'critical' : lead <= 6 ? 'serious' : 'warning',
        title: `${team.name} runs out of capacity in ${lead} month${lead === 1 ? '' : 's'}`,
        detail: `Median projection crosses 100% utilisation in ${fmtMonth(proj.months[breachIdx])}, about ${shortfall.toFixed(1)} FTE short of a sustainable load.`,
        leadMonths: lead,
        probability: probNext6,
        evidence: [
          `Projected utilisation ${fmtPct(tp.utilization[breachIdx].p50)} (range ${fmtPct(tp.utilization[breachIdx].p10)}–${fmtPct(tp.utilization[breachIdx].p90)})`,
          `${fmtPct(probNext6)} of simulated futures show a >1 FTE shortage within 6 months`,
        ],
        action: seasonal
          ? `Book ${Math.ceil(shortfall)} temporary or RPO recruiter${Math.ceil(shortfall) === 1 ? '' : 's'} for the ${fmtMonth(proj.months[breachIdx])} peak; it is seasonal, so permanent hires would sit idle afterwards.`
          : `Open ${Math.ceil(shortfall)} recruiter requisition${Math.ceil(shortfall) === 1 ? '' : 's'} now (≈2 months lead time), or shift work through automation from the AI Radar.`,
      });
    } else if (strainIdx >= 0 && strainIdx < 9) {
      out.push({
        id: `${team.id}-strain`,
        teamId: team.id,
        severity: 'warning',
        title: `${team.name} drifting above sustainable load`,
        detail: `Utilisation passes ${fmtPct(SUSTAINABLE_UTIL + 0.07)} from ${fmtMonth(proj.months[strainIdx])}: quality and time-to-fill start to slip.`,
        leadMonths: strainIdx + 1,
        probability: probNext6,
        evidence: [`Projected utilisation ${fmtPct(tp.utilization[strainIdx].p50)} in ${fmtMonth(proj.months[strainIdx])}`],
        action: 'Protect the team from new low-value work and confirm backfills are approved before leavers go.',
      });
    }

    // 2. Leading: demand acceleration (last 3 months vs same 3 months a year earlier).
    if (hist.length >= 15) {
      const recent = sum(hist.slice(-3).map((h) => h.requisitions));
      const lastYear = sum(hist.slice(-15, -12).map((h) => h.requisitions));
      const yoy = lastYear > 0 ? recent / lastYear - 1 : 0;
      if (yoy > 0.12) {
        out.push({
          id: `${team.id}-demand`,
          teamId: team.id,
          severity: yoy > 0.25 ? 'serious' : 'warning',
          title: `${team.name} demand accelerating`,
          detail: `Requisitions in the last 3 months are ${fmtPct(yoy)} above the same period last year.`,
          leadMonths: null,
          probability: null,
          evidence: [`${recent} reqs vs ${lastYear} a year ago`],
          action: 'Validate the hiring plan with business leaders: is this a step change or a spike?',
        });
      }
    }

    // 3. Leading: attrition spike.
    const attrRecent = mean(hist.slice(-3).map((h) => h.attritionRate));
    const attrBase = mean(hist.slice(-15, -3).map((h) => h.attritionRate));
    if (attrBase > 0 && attrRecent / attrBase > 1.3) {
      out.push({
        id: `${team.id}-attrition`,
        teamId: team.id,
        severity: attrRecent / attrBase > 1.6 ? 'serious' : 'warning',
        title: `${team.name} recruiter attrition rising`,
        detail: `Monthly attrition ${fmtPct(attrRecent, 1)} vs ${fmtPct(attrBase, 1)} baseline (${(attrRecent * 12 * 100).toFixed(0)}% annualised).`,
        leadMonths: null,
        probability: null,
        evidence: [`${(attrRecent / attrBase).toFixed(1)}× the previous 12-month average`],
        action: 'Run stay interviews this month; workload is the usual driver when demand is also rising.',
      });
    }

    // 4. Leading: time-to-fill drift.
    const ttf6 = hist.slice(-6).map((h) => h.timeToFill);
    const { slope } = linearFit(ttf6);
    if (slope > 0.6) {
      out.push({
        id: `${team.id}-ttf`,
        teamId: team.id,
        severity: slope > 1.5 ? 'serious' : 'warning',
        title: `${team.name} time-to-fill creeping up`,
        detail: `Time-to-fill is rising ${slope.toFixed(1)} days per month over the last 6 months (now ${ttf6.at(-1)?.toFixed(0)} days).`,
        leadMonths: null,
        probability: null,
        evidence: [`${ttf6[0].toFixed(0)} → ${ttf6.at(-1)?.toFixed(0)} days`],
        action: 'Check where requisitions wait longest (screening, scheduling, offer) before adding people.',
      });
    }

    // 5. Leading: SLA breaches.
    const sla = mean(hist.slice(-3).map((h) => h.slaBreachPct));
    if (sla > 0.12) {
      out.push({
        id: `${team.id}-sla`,
        teamId: team.id,
        severity: sla > 0.2 ? 'serious' : 'warning',
        title: `${team.name} SLA breaches elevated`,
        detail: `${fmtPct(sla)} of requisitions breached SLA over the last 3 months.`,
        leadMonths: null,
        probability: null,
        evidence: [`3-month average ${fmtPct(sla)}`],
        action: 'Agree a temporary SLA triage with hiring managers to protect priority roles.',
      });
    }

    if (out.length === before) {
      out.push({
        id: `${team.id}-ok`,
        teamId: team.id,
        severity: 'good',
        title: `${team.name} stable`,
        detail: 'No leading indicator is outside its normal range and the projection stays within sustainable load.',
        leadMonths: null,
        probability: null,
        evidence: [],
        action: 'No action needed. Candidate team to lend capacity to stretched teams.',
      });
    }
  }

  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (a.leadMonths ?? 99) - (b.leadMonths ?? 99));
}
