import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';

// End-to-end tests of the web version in Chromium, on the built page as Cloudflare serves it, headers and all, against
// the Firebase emulators (needs Java 21): npm run build:e2e, then npm run test:e2e. Never a real project or account.
//
// No model is configured, so tests use exact locators and assertions only.
//
// E2E_CDP_ENDPOINT (for example http://127.0.0.1:9222) attaches to a Chromium that is already running instead of
// launching one: useful where the browser download is blocked.
const cdpEndpoint = process.env.E2E_CDP_ENDPOINT;

export default {
  tests: ['e2e/**/*.e2e.ts'],
  // Every test empties the one pair of emulators.
  workers: 1,
  retries: 0,
  targets: [
    {
      engine: web({
        timezoneId: 'Asia/Manila',
        connect: cdpEndpoint ? { cdpEndpoint: () => cdpEndpoint } : undefined,
      }),
      app: {
        url: 'http://127.0.0.1:0',
        identity: 'alpha-premier-attendance-web',
        command: {
          executable: 'npx',
          args: ['wrangler', 'dev', '--assets', 'dist-e2e', '--ip', '127.0.0.1', '--port', '{port}', '--inspector-port', '0', '--show-interactive-dev-session=false'],
          log: '.e2e/logs/app.log',
        },
      },
    },
  ],
} satisfies E2EConfig;
