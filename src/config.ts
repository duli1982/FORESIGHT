/**
 * ─────────────────────────────────────────────────────────────
 *  GEMINI API KEY — add yours here
 * ─────────────────────────────────────────────────────────────
 * Option A (recommended): copy `.env.example` to `.env` and set VITE_GEMINI_API_KEY.
 *   `.env` is git-ignored, so the key never ends up in version control.
 * Option B: paste the key between the quotes of GEMINI_API_KEY_INLINE below.
 *   Only do this on your own machine and never commit or share this file afterwards.
 *
 * Get a key at https://aistudio.google.com/app/apikey
 *
 * Note: this is a browser app, so the key is readable by anyone who can open the
 * running app. Keep it local (npm run dev) or put a small proxy in front before hosting it.
 */
const GEMINI_API_KEY_INLINE = '';

// Only used by `npm run dev`. Production builds never contain a key: the published site calls
// Gemini through the Cloudflare function in functions/api/brief.ts (see vite.config.ts too).
export const GEMINI_API_KEY: string = import.meta.env.DEV
  ? (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) || GEMINI_API_KEY_INLINE
  : '';

/** Model used for the Executive Brief. Flash is fast and cheap; switch to a Pro model for deeper reasoning. */
export const GEMINI_MODEL: string = (import.meta.env.VITE_GEMINI_MODEL as string | undefined) || 'gemini-2.5-flash';
