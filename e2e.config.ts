import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { ADMIN_PIN } from './e2e/support/people';

// End-to-end tests of the kiosk, the live view and Admin in Chromium (npm run test:e2e). The Node server serves the
// built screens (client/dist) and keeps every record in memory, so a run starts empty, writes nothing to disk and
// never reaches Google Sheets, Firebase or the office's database. Build first: npm run build:fast.
//
// This is not the shipped backend: the desktop app answers from Rust (src-tauri), which `npm run rust:test` and the
// verify-alpha-premier-attendance skill cover.
//
// No model is configured, so tests use exact locators and assertions only.
//
// E2E_CDP_ENDPOINT (for example http://127.0.0.1:9222) attaches to a Chromium that is already running instead of
// launching one: useful where the browser download is blocked.
const cdpEndpoint = process.env.E2E_CDP_ENDPOINT;

export default {
  tests: ['e2e/**/*.e2e.ts'],
  targets: [
    {
      engine: web({
        timezoneId: 'Asia/Manila',
        connect: cdpEndpoint ? { cdpEndpoint: () => cdpEndpoint } : undefined,
      }),
      app: {
        url: 'http://127.0.0.1:0',
        command: {
          executable: process.execPath,
          args: ['server/dist/index.js'],
          env: {
            SHEETS_MODE: 'memory',
            HOST: '127.0.0.1',
            PORT: '{port}',
            CLIENT_ORIGIN: 'http://127.0.0.1:{port}',
            ENABLE_CARD_SETUP: 'true',
            ENABLE_ADMIN: 'true',
            SETUP_ADMIN_PIN: ADMIN_PIN,
            ADMIN_PIN,
            ADMIN_SESSION_SECRET: 'end-to-end-tests-only',
            // A person taps in and out seconds apart here, and the whole suite is one address.
            SCAN_COOLDOWN_SECONDS: '0',
            RATE_LIMIT_MAX: '100000',
          },
          log: '.e2e/logs/app.log',
        },
      },
    },
  ],
} satisfies E2EConfig;
