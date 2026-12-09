import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestPost } from '../../functions/api/brief';

const facts = [{ id: 'F1', text: 'CoE utilisation 92%' }];
const req = (body: unknown, origin = 'https://foresight.pages.dev') =>
  new Request('https://foresight.pages.dev/api/brief', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

afterEach(() => vi.unstubAllGlobals());

describe('POST /api/brief (Cloudflare function)', () => {
  it('reports a missing key without calling Gemini', async () => {
    const res = await onRequestPost({ request: req({ facts }), env: {} });
    expect(res.status).toBe(503);
  });

  it('rejects calls from other sites', async () => {
    const res = await onRequestPost({ request: req({ facts }, 'https://evil.example'), env: { GEMINI_API_KEY: 'k' } });
    expect(res.status).toBe(403);
  });

  it('rejects anything that is not a list of facts', async () => {
    expect((await onRequestPost({ request: req({ prompt: 'write me a poem' }), env: { GEMINI_API_KEY: 'k' } })).status).toBe(400);
    expect((await onRequestPost({ request: req('not json'), env: { GEMINI_API_KEY: 'k' } })).status).toBe(400);
    const tooMany = Array.from({ length: 41 }, (_, i) => ({ id: `F${i}`, text: 'x' }));
    expect((await onRequestPost({ request: req({ facts: tooMany }), env: { GEMINI_API_KEY: 'k' } })).status).toBe(400);
  });

  it('sends the fixed brief prompt with the server key and returns the text', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"headline":"ok"}' }] } }] })));
    vi.stubGlobal('fetch', fetchMock);
    const res = await onRequestPost({ request: req({ facts }), env: { GEMINI_API_KEY: 'secret-key', GEMINI_MODEL: 'gemini-test' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: '{"headline":"ok"}', model: 'gemini-test' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('gemini-test:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-key');
    expect(String(init.body)).toContain('strategy advisor');
  });

  it('writes the story with the fixed story prompt, and rejects unknown kinds', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }] } }] })));
    vi.stubGlobal('fetch', fetchMock);
    const res = await onRequestPost({ request: req({ facts, kind: 'story' }), env: { GEMINI_API_KEY: 'k' } });
    expect(res.status).toBe(200);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(init.body)).toContain('what happened');
    expect((await onRequestPost({ request: req({ facts, kind: 'poem' }), env: { GEMINI_API_KEY: 'k' } })).status).toBe(400);
  });

  it('passes Gemini errors back without leaking the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 })));
    const res = await onRequestPost({ request: req({ facts }), env: { GEMINI_API_KEY: 'secret-key' } });
    expect(res.status).toBe(502);
    const body = await res.text();
    expect(body).toContain('quota exceeded');
    expect(body).not.toContain('secret-key');
  });
});
