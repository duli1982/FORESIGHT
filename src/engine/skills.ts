/**
 * Future skills mapping. Demand for each capability moves with AI adoption
 * (orchestration and analytics rise, manual screening and scheduling fall).
 * Gap = demand − today's supply, per year-end, for the chosen scenario.
 */
import type { Month, Scenario, Skill } from '../types';
import { aiAdoption } from './ai';
import { monthDiff } from './model';
import { clamp } from './util';

export interface SkillOutlook {
  skill: Skill;
  points: { label: string; adoption: number; demand: number; gap: number }[];
}

export function skillOutlook(skills: Skill[], asOf: Month, scenario: Scenario): SkillOutlook[] {
  const year = Number(asOf.slice(0, 4));
  const checkpoints = [0, 1, 2].map((k) => `${year + k}-12`);
  return skills.map((skill) => ({
    skill,
    points: checkpoints.map((m) => {
      const adoption = aiAdoption(monthDiff(m, asOf), scenario.aiAcceleration);
      const demand = clamp(skill.baseDemand + skill.aiSensitivity * adoption, 0.02, 0.98);
      return { label: m.slice(0, 4), adoption, demand, gap: demand - skill.supply };
    }),
  }));
}

export interface ReskillPlan {
  /** Share of the workforce whose time frees up from declining skills by the last checkpoint. */
  redeployable: number;
  /** Rising/core skills with a shortage at the last checkpoint, largest first. */
  priorities: { skill: Skill; gap: number }[];
}

export function reskillPlan(outlook: SkillOutlook[]): ReskillPlan {
  const last = (o: SkillOutlook) => o.points[o.points.length - 1];
  const redeployable = outlook
    .filter((o) => o.skill.family === 'Declining')
    .reduce((a, o) => a + Math.max(0, -last(o).gap), 0) / Math.max(1, outlook.filter((o) => o.skill.family === 'Declining').length);
  const priorities = outlook
    .filter((o) => o.skill.family !== 'Declining' && last(o).gap > 0.02)
    .map((o) => ({ skill: o.skill, gap: last(o).gap }))
    .sort((a, b) => b.gap - a.gap);
  return { redeployable, priorities };
}
