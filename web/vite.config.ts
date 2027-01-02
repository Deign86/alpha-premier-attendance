import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import published from './headers.json' with { type: 'json' };

// Each build has a name: the commit it is made of where GitHub says it, else the time. It is in the page
// and in version.json, which a page left open asks for to know whether a newer one is out (src/update.tsx).
const commit = process.env.GITHUB_SHA;
const build = commit ? commit.slice(0, 7) : Date.now().toString(36);

// The preview the end-to-end tests run on answers with the headers the site is published with (headers.json), and may
// reach the Firebase emulators on this computer besides.
const headers = Object.fromEntries(Object.entries(published).map(([name, value]) => [name, value.replace('connect-src', 'connect-src http://127.0.0.1:*')]));

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
      },
    },
  ],
  define: { __BUILD__: JSON.stringify(build) },
  // The dates, the statuses, the logo and the typefaces are the desktop app's own files, one folder up.
  resolve: { alias: { '@rfid-attendance/shared': fileURLToPath(new URL('../shared/src/api-contracts.ts', import.meta.url)) } },
  server: { fs: { allow: ['..'] } },
  preview: { headers },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1000 },
});
