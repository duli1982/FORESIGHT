/**
 * Gemini access for the app, in one of two modes:
 *  - 'direct'  local development (`npm run dev`) with a key in .env: the browser calls Gemini itself.
 *  - 'server'  the published site: the browser calls /api/brief, a Cloudflare Pages Function that
 *              holds the key as an encrypted secret, so the key never reaches visitors.
 *  - 'off'     local development without a key: the rule-based writer is used.
 */
import { GEMINI_API_KEY, GEMINI_MODEL } from '../config';
import { callGemini } from './geminiCall';
import { promptFor, type Fact, type PromptKind } from './prompt';

export type GeminiMode = 'direct' | 'server' | 'off';

export function geminiMode(): GeminiMode {
  if (!import.meta.env.DEV) return 'server';
  return GEMINI_API_KEY.trim() ? 'direct' : 'off';
}

/** Ask Gemini for a brief or a data story built from the given facts. Returns the raw model text and the model used. */
export async function generateBrief(facts: Fact[], signal?: AbortSignal, kind: PromptKind = 'brief'): Promise<{ text: string; model: string }> {
  const mode = geminiMode();
  if (mode === 'off') throw new Error('No Gemini API key configured (see .env or src/config.ts).');
  if (mode === 'direct') {
    const { system, user } = promptFor(kind, facts);
    return { text: await callGemini({ apiKey: GEMINI_API_KEY, model: GEMINI_MODEL, system, user, json: true, signal }), model: GEMINI_MODEL };
  }
  const res = await fetch('/api/brief', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ facts, kind }),
    signal,
  });
  const body = (await res.json().catch(() => ({}))) as { text?: string; model?: string; error?: string };
  if (!res.ok || !body.text) throw new Error(body.error ?? `Brief service error (${res.status}).`);
  return { text: body.text, model: body.model ?? 'gemini' };
}

export function geminiLabel(): string {
  const mode = geminiMode();
  return mode === 'direct' ? `Gemini · ${GEMINI_MODEL}` : mode === 'server' ? 'Gemini · via secure server' : 'Gemini key not set';
}
