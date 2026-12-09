/**
 * The brief prompt, shared by the browser (local dev) and the Cloudflare function
 * (production), so both send Gemini exactly the same instructions.
 * No imports: this file must bundle cleanly on its own for the server.
 */

export interface Fact {
  id: string;
  text: string;
}

/** Limits the server enforces so the endpoint can only be used to write FORESIGHT briefs. */
export const MAX_FACTS = 40;
export const MAX_FACT_CHARS = 500;

/** The two writing jobs the endpoint accepts; anything else is rejected. */
export type PromptKind = 'brief' | 'story';

export function promptFor(kind: PromptKind, facts: Fact[]): { system: string; user: string } {
  return kind === 'story' ? buildStoryPrompt(facts) : buildPrompt(facts);
}

/** "What happened and what will happen", in plain language for a team or leadership audience. */
export function buildStoryPrompt(facts: Fact[]): { system: string; user: string } {
  const system = [
    'You explain recruitment data to the head of a recruitment Centre of Excellence and their leadership team.',
    'Tell the story of the numbers in plain, specific language: first what happened, then what will happen, then what to do.',
    'Use ONLY the numbered facts provided. Never invent numbers, names or causes the facts do not state. Each point cites the fact IDs it relies on.',
    'Where a fact is marked as an estimate or forecast, say so briefly. Keep each point to one or two sentences.',
  ].join(' ');
  const user = [
    'FACTS:',
    ...facts.map((f) => `${f.id}: ${f.text}`),
    '',
    'Return JSON only, with this exact shape:',
    '{"headline": string (max 15 words, the single most important takeaway),',
    ' "happened": [{"text": string, "evidence": ["F1",...]}] (3 to 5 points, most important first),',
    ' "willHappen": [{"text": string, "evidence": ["F1",...]}] (3 to 5 points),',
    ' "actions": [{"text": string, "evidence": ["F1",...]}] (2 to 4 concrete actions)}',
  ].join('\n');
  return { system, user };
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
