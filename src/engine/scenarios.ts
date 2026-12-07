import type { Scenario } from '../types';

export const BASELINE: Scenario = { id: 'baseline', name: 'Baseline', demandGrowth: 0, budgetChange: 0, aiAcceleration: 1, attritionShock: 0 };

/** Preset futures leaders most often ask about. Users can also build their own. */
export const PRESETS: Scenario[] = [
  BASELINE,
  { id: 'surge', name: 'Demand surge', demandGrowth: 0.25, budgetChange: 0, aiAcceleration: 1, attritionShock: 0 },
  { id: 'squeeze', name: 'Budget squeeze', demandGrowth: 0, budgetChange: -0.15, aiAcceleration: 1, attritionShock: 0 },
  { id: 'ai-leap', name: 'AI leap', demandGrowth: 0, budgetChange: 0, aiAcceleration: 2, attritionShock: 0 },
  { id: 'storm', name: 'Perfect storm', demandGrowth: 0.2, budgetChange: -0.1, aiAcceleration: 0.6, attritionShock: 0.006 },
];

export function describeScenario(s: Scenario): string {
  const parts: string[] = [];
  if (s.demandGrowth) parts.push(`demand ${s.demandGrowth > 0 ? '+' : ''}${Math.round(s.demandGrowth * 100)}%/yr`);
  if (s.budgetChange) parts.push(`headcount budget ${s.budgetChange > 0 ? '+' : ''}${Math.round(s.budgetChange * 100)}%`);
  if (s.aiAcceleration !== 1) parts.push(`AI adoption ×${s.aiAcceleration.toFixed(1)}`);
  if (s.attritionShock) parts.push(`attrition +${(s.attritionShock * 100).toFixed(1)}pp/mo`);
  return parts.length ? parts.join(' · ') : 'current trends continue';
}
