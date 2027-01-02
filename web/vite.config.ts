import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Each build has a name: the commit it is made of where Cloudflare or GitHub says it, else the time. It is in the page
// and in version.json, which a page left open asks for to know whether a newer one is out (src/update.tsx).
const commit = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA;
const build = commit ? commit.slice(0, 7) : Date.now().toString(36);

const E2E_HEADERS = fileURLToPath(new URL('dist-e2e/_headers', import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
      },
    },
    // The end-to-end tests' page is served with the headers the site is published with, and may reach the Firebase
    // emulators on this computer besides.
    mode === 'e2e' && {
      name: 'emulators',
      async closeBundle() {
        const headers = await readFile(E2E_HEADERS, 'utf8');
        await writeFile(E2E_HEADERS, headers.replace('connect-src', 'connect-src http://127.0.0.1:*'));
      },
    },
  ],
  define: { __BUILD__: JSON.stringify(build) },
  // The dates, the statuses, the logo and the typefaces are the desktop app's own files, one folder up.
  resolve: { alias: { '@rfid-attendance/shared': fileURLToPath(new URL('../shared/src/api-contracts.ts', import.meta.url)) } },
  server: { fs: { allow: ['..'] } },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1000 },
}));
