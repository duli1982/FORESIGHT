/**
 * Realistic synthetic dataset for a recruitment Centre of Excellence.
 * Shaped like typical ATS / HRIS monthly exports so real data can replace it 1:1
 * through the Data view (CSV import). Generated from a fixed seed: every run is identical.
 */
import type { Dataset, MonthlyActual, Process, Skill, Team } from '../types';
import { PRODUCTIVE_HOURS, aiAdoption, timeToFill } from '../engine/ai';
import { clamp, gauss, monthIndex, monthRange, rng } from '../engine/util';

export const AS_OF = '2026-11';
const HISTORY_MONTHS = 24;

export const TEAMS: Team[] = [
  { id: 'tech', name: 'Tech & Digital', hoursPerReq: 38, costPerFte: 6200, baseTimeToFill: 52, aiCeiling: 0.35 },
  { id: 'corp', name: 'Corporate Functions', hoursPerReq: 30, costPerFte: 5600, baseTimeToFill: 41, aiCeiling: 0.4 },
  { id: 'vol', name: 'Volume & Early Careers', hoursPerReq: 9, costPerFte: 4800, baseTimeToFill: 24, aiCeiling: 0.55 },
  { id: 'exec', name: 'Executive Search', hoursPerReq: 95, costPerFte: 9000, baseTimeToFill: 88, aiCeiling: 0.2 },
  { id: 'src', name: 'Sourcing & Talent Intel', hoursPerReq: 22, costPerFte: 5200, baseTimeToFill: 35, aiCeiling: 0.45 },
];

/** Generation profile per team: demand level, growth, seasonality, staffing behaviour. */
const PROFILE: Record<string, {
  reqs0: number; growth: number; season: number[]; fteGrowth: number; startUtil: number; attrition: number; attritionDrift: number;
}> = {
  // Demand growing fast, headcount lagging → heading for overload.
  tech: { reqs0: 58, growth: 0.18, season: [1.05, 1.1, 1.08, 1, 0.98, 0.95, 0.85, 0.82, 1.05, 1.08, 1.02, 0.92], fteGrowth: 0.06, startUtil: 0.8, attrition: 0.014, attritionDrift: 0.012 },
  // Stable, slight decline in demand.
  corp: { reqs0: 70, growth: -0.03, season: [1.08, 1.05, 1.02, 1, 1, 0.95, 0.9, 0.88, 1.05, 1.05, 1.02, 0.95], fteGrowth: -0.02, startUtil: 0.82, attrition: 0.012, attritionDrift: 0 },
  // Strong campus seasonality (Feb and Sep peaks).
  vol: { reqs0: 260, growth: 0.08, season: [1.05, 1.35, 1.1, 0.9, 0.85, 0.8, 0.85, 1.0, 1.4, 1.1, 0.85, 0.75], fteGrowth: 0.04, startUtil: 0.8, attrition: 0.02, attritionDrift: 0.004 },
  // Low volume, very stable.
  exec: { reqs0: 9, growth: 0.02, season: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], fteGrowth: 0, startUtil: 0.83, attrition: 0.008, attritionDrift: 0 },
  // Growing as hiring managers lean on talent intelligence.
  src: { reqs0: 64, growth: 0.15, season: [1.04, 1.06, 1.04, 1, 0.98, 0.96, 0.9, 0.9, 1.04, 1.06, 1.02, 0.96], fteGrowth: 0.08, startUtil: 0.79, attrition: 0.015, attritionDrift: 0.003 },
};

function generateActuals(): MonthlyActual[] {
  const rand = rng(20261207);
  const months = monthRange('2024-12', HISTORY_MONTHS);
  const rows: MonthlyActual[] = [];
  for (const team of TEAMS) {
    const p = PROFILE[team.id];
    const fte0 = (p.reqs0 * team.hoursPerReq * (1 - team.aiCeiling * aiAdoption(-HISTORY_MONTHS))) / (PRODUCTIVE_HOURS * p.startUtil);
    months.forEach((month, t) => {
      const fromAsOf = t - (HISTORY_MONTHS - 1);
      const trend = p.reqs0 * Math.pow(1 + p.growth, t / 12);
      const requisitions = Math.max(1, Math.round(trend * p.season[monthIndex(month)] * (1 + 0.05 * gauss(rand))));
      const recruiterFte = Math.round(fte0 * Math.pow(1 + p.fteGrowth, t / 12) * (1 + 0.015 * gauss(rand)) * 10) / 10;
      const adoption = aiAdoption(fromAsOf);
      const util = (requisitions * team.hoursPerReq * (1 - team.aiCeiling * adoption)) / (recruiterFte * PRODUCTIVE_HOURS);
      const ttf = timeToFill(team.baseTimeToFill, util, team.aiCeiling, adoption) * (1 + 0.04 * gauss(rand));
      const attritionRate = clamp(p.attrition + p.attritionDrift * Math.max(0, (t - 14) / 10) + 0.003 * gauss(rand), 0, 0.2);
      const slaBreachPct = clamp(0.05 + 0.6 * Math.max(0, util - 0.85) + 0.015 * gauss(rand), 0, 1);
      rows.push({
        month,
        teamId: team.id,
        requisitions,
        hires: Math.round(requisitions * (0.86 + 0.05 * gauss(rand))),
        recruiterFte,
        timeToFill: Math.round(ttf * 10) / 10,
        attritionRate: Math.round(attritionRate * 1000) / 1000,
        slaBreachPct: Math.round(slaBreachPct * 1000) / 1000,
      });
    });
  }
  return rows;
}

export const PROCESSES: Process[] = [
  { id: 'p1', name: 'CV screening & shortlisting', teamId: 'vol', monthlyVolume: 5200, minutesPerUnit: 6, repeatability: 0.85, dataReadiness: 0.8, complexity: 0.35, currentAdoption: 0.15 },
  { id: 'p2', name: 'Interview scheduling', teamId: 'corp', monthlyVolume: 1900, minutesPerUnit: 22, repeatability: 0.95, dataReadiness: 0.85, complexity: 0.2, currentAdoption: 0.25 },
  { id: 'p3', name: 'Candidate status updates & FAQs', teamId: 'vol', monthlyVolume: 7400, minutesPerUnit: 4, repeatability: 0.9, dataReadiness: 0.75, complexity: 0.25, currentAdoption: 0.1 },
  { id: 'p4', name: 'Job ad & JD drafting', teamId: 'tech', monthlyVolume: 140, minutesPerUnit: 55, repeatability: 0.7, dataReadiness: 0.7, complexity: 0.3, currentAdoption: 0.3 },
  { id: 'p5', name: 'Offer letter generation', teamId: 'corp', monthlyVolume: 210, minutesPerUnit: 35, repeatability: 0.9, dataReadiness: 0.9, complexity: 0.3, currentAdoption: 0.05 },
  { id: 'p6', name: 'Boolean search & outreach', teamId: 'src', monthlyVolume: 3100, minutesPerUnit: 9, repeatability: 0.65, dataReadiness: 0.6, complexity: 0.5, currentAdoption: 0.2 },
  { id: 'p7', name: 'Hiring-manager intake notes', teamId: 'tech', monthlyVolume: 150, minutesPerUnit: 40, repeatability: 0.6, dataReadiness: 0.55, complexity: 0.45, currentAdoption: 0 },
  { id: 'p8', name: 'MBR / QBR pipeline reporting', teamId: 'src', monthlyVolume: 24, minutesPerUnit: 360, repeatability: 0.85, dataReadiness: 0.5, complexity: 0.4, currentAdoption: 0.1 },
  { id: 'p9', name: 'Reference & background check chasing', teamId: 'corp', monthlyVolume: 320, minutesPerUnit: 25, repeatability: 0.8, dataReadiness: 0.65, complexity: 0.35, currentAdoption: 0 },
  { id: 'p10', name: 'Assessment scoring', teamId: 'vol', monthlyVolume: 2600, minutesPerUnit: 7, repeatability: 0.75, dataReadiness: 0.7, complexity: 0.55, currentAdoption: 0.05 },
  { id: 'p11', name: 'Salary & market benchmarking', teamId: 'exec', monthlyVolume: 40, minutesPerUnit: 150, repeatability: 0.5, dataReadiness: 0.45, complexity: 0.6, currentAdoption: 0 },
  { id: 'p12', name: 'Executive candidate briefing packs', teamId: 'exec', monthlyVolume: 30, minutesPerUnit: 180, repeatability: 0.4, dataReadiness: 0.4, complexity: 0.75, currentAdoption: 0 },
  { id: 'p13', name: 'Onboarding handover to HR', teamId: 'corp', monthlyVolume: 230, minutesPerUnit: 20, repeatability: 0.9, dataReadiness: 0.6, complexity: 0.5, currentAdoption: 0.1 },
];

export const SKILLS: Skill[] = [
  { id: 's1', name: 'AI agent orchestration', family: 'Rising', supply: 0.1, baseDemand: 0.12, aiSensitivity: 0.7 },
  { id: 's2', name: 'Prompt & workflow design', family: 'Rising', supply: 0.18, baseDemand: 0.18, aiSensitivity: 0.6 },
  { id: 's3', name: 'Talent intelligence & market analytics', family: 'Rising', supply: 0.22, baseDemand: 0.25, aiSensitivity: 0.45 },
  { id: 's4', name: 'Data storytelling for leaders', family: 'Rising', supply: 0.3, baseDemand: 0.33, aiSensitivity: 0.35 },
  { id: 's5', name: 'Change & adoption leadership', family: 'Rising', supply: 0.2, baseDemand: 0.22, aiSensitivity: 0.4 },
  { id: 's6', name: 'Candidate experience design', family: 'Rising', supply: 0.35, baseDemand: 0.38, aiSensitivity: 0.25 },
  { id: 's7', name: 'Responsible AI & compliance', family: 'Core', supply: 0.25, baseDemand: 0.28, aiSensitivity: 0.5 },
  { id: 's8', name: 'Hiring-manager advisory', family: 'Core', supply: 0.6, baseDemand: 0.6, aiSensitivity: 0.2 },
  { id: 's9', name: 'Stakeholder influence', family: 'Core', supply: 0.65, baseDemand: 0.6, aiSensitivity: 0.1 },
  { id: 's10', name: 'Employer branding', family: 'Core', supply: 0.4, baseDemand: 0.4, aiSensitivity: 0.05 },
  { id: 's11', name: 'Manual CV screening', family: 'Declining', supply: 0.85, baseDemand: 0.75, aiSensitivity: -0.65 },
  { id: 's12', name: 'Interview scheduling admin', family: 'Declining', supply: 0.8, baseDemand: 0.6, aiSensitivity: -0.6 },
  { id: 's13', name: 'Manual Excel reporting', family: 'Declining', supply: 0.7, baseDemand: 0.5, aiSensitivity: -0.5 },
];

export function sampleDataset(): Dataset {
  return { teams: TEAMS, actuals: generateActuals(), processes: PROCESSES, skills: SKILLS, asOf: AS_OF, source: 'sample' };
}
