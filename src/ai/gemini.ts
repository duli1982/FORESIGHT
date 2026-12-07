/**
 * Minimal Gemini client (Google Generative Language REST API, v1beta).
 * Sends a system instruction + one user message and returns the text of the first candidate.
 */
import { GEMINI_API_KEY, GEMINI_MODEL } from '../config';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function geminiConfigured(): boolean {
  return GEMINI_API_KEY.trim().length > 0;
}

export async function generate(system: string, user: string, opts: { json?: boolean; signal?: AbortSignal } = {}): Promise<string> {
  if (!geminiConfigured()) throw new Error('No Gemini API key configured (see src/config.ts).');
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    signal: opts.signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0.3,
        // Generous limit: "thinking" models spend part of it on reasoning before answering.
        maxOutputTokens: 8192,
        ...(opts.json ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });

  if (!res.ok) {
    // Surface Google's error message but never echo the key.
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.error?.message) message = `${res.status}: ${body.error.message}`;
    } catch {
      /* keep status text */
    }
    throw new Error(`Gemini request failed — ${message}`);
  }

  const body = await res.json();
  const text: string | undefined = body?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('');
  if (!text) {
    const reason = body?.candidates?.[0]?.finishReason ?? body?.promptFeedback?.blockReason ?? 'empty response';
    throw new Error(`Gemini returned no text (${reason}).`);
  }
  return text;
}

export { GEMINI_MODEL };
