import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig } from '@playwright/test';
import { parse as parseDotenv } from 'dotenv';

/**
 * End-to-end: a real browser against `next dev` on its own port, pointed at
 * the Neon `test` branch (never the dev or production database), with its own
 * dev-tools state file so it cannot disturb the state your `npm run dev`
 * session is in. TESTING §D Layer 3: few tests, only the paths where the
 * layers meet — the button, the server action, the transaction, the page.
 */

const envFile = parseDotenv(readFileSync('.env.local'));
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? envFile.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL || !/test/i.test(TEST_DATABASE_URL)) {
  throw new Error('E2E needs TEST_DATABASE_URL (a URL containing "test") in .env.local');
}
process.env.E2E_DATABASE_URL = TEST_DATABASE_URL;

const PORT = 3100;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      TV_DEV_STATE_FILE: join(tmpdir(), 'tv-e2e-dev-state.json'),
    },
  },
});
