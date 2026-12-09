/**
 * Cloudflare Pages Function: POST /api/brief
 *
 * Writes the executive brief or the data story with Gemini on the server, so the API key stays a
 * Cloudflare secret and never reaches the browser. It only accepts FORESIGHT facts and one of two
 * fixed prompts, so it can't be used as a general-purpose Gemini proxy.
 *
 * Secrets / variables (Cloudflare dashboard → Pages project → Settings → Variables and Secrets):
 *   GEMINI_API_KEY  required, encrypted secret
 *   GEMINI_MODEL    optional, defaults to gemini-2.5-flash
 */
import { callGemini } from '../../src/ai/geminiCall';
import { promptFor, MAX_FACTS, MAX_FACT_CHARS, type Fact, type PromptKind } from '../../src/ai/prompt';

interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
}

interface Context {
  request: Request;
  env: Env;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  // Only the FORESIGHT page itself may call this endpoint.
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return json(403, { error: 'Cross-site requests are not allowed.' });

  if (!env.GEMINI_API_KEY) return json(503, { error: 'Gemini is not configured on the server yet (missing GEMINI_API_KEY secret).' });

  const raw = await request.text();
  if (raw.length > 30_000) return json(413, { error: 'Request too large.' });

  let facts: Fact[];
  let kind: PromptKind = 'brief';
  try {
    const parsed = JSON.parse(raw) as { facts?: unknown; kind?: unknown };
    if (parsed.kind !== undefined && parsed.kind !== 'brief' && parsed.kind !== 'story') throw new Error();
    if (parsed.kind === 'story') kind = 'story';
    if (!Array.isArray(parsed.facts) || parsed.facts.length === 0 || parsed.facts.length > MAX_FACTS) throw new Error();
    facts = parsed.facts.map((f, i) => {
      const fact = f as Partial<Fact>;
      if (typeof fact.text !== 'string') throw new Error();
      return { id: `F${i + 1}`, text: fact.text.slice(0, MAX_FACT_CHARS) };
    });
  } catch {
    return json(400, { error: 'Expected { facts: [{ id, text }], kind?: "brief" | "story" }.' });
  }

  const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
  try {
    const { system, user } = promptFor(kind, facts);
    const text = await callGemini({ apiKey: env.GEMINI_API_KEY, model, system, user, json: true });
    return json(200, { text, model });
  } catch (e) {
    return json(502, { error: (e as Error).message });
  }
}
