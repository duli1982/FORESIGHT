import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Must run before Vite resolves its mode, so it sits at module level.
if (process.argv.includes('build')) process.env.NODE_ENV = 'production';

export default defineConfig(({ command }) => ({
  plugins: [react()],
  server: { port: 5180 },
  build: { chunkSizeWarningLimit: 700 },
  // Production builds are always real production builds, even on machines where a global
  // NODE_ENV=development is set (that would otherwise make Vite and React build in dev mode).
  // The Gemini key is blanked as a safety net: the published site uses the Cloudflare function.
  define: command === 'build' ? { 'import.meta.env.VITE_GEMINI_API_KEY': '""' } : {},
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
