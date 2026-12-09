/**
 * Raw call to the Gemini REST API (Google Generative Language, v1beta).
 * Used by the browser in local development and by the Cloudflare function in production.
 * No imports and no import.meta.env, so it bundles cleanly on the server.
 */
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface GeminiCall {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  json?: boolean;
  signal?: AbortSignal;
}

export async function callGemini({ apiKey, model, system, user, json, signal }: GeminiCall): Promise<string> {
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0.3,
        // Generous limit: "thinking" models spend part of it on reasoning before answering.
        maxOutputTokens: 8192,
        ...(json ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });

  if (!res.ok) {
    // Surface Google's error message but never echo the key.
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) message = `${res.status}: ${body.error.message}`;
    } catch {
      /* keep status text */
    }
    throw new Error(`Gemini request failed — ${message}`);
  }

  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
  if (!text) {
    const reason = body?.candidates?.[0]?.finishReason ?? body?.promptFeedback?.blockReason ?? 'empty response';
    throw new Error(`Gemini returned no text (${reason}).`);
  }
  return text;
}
