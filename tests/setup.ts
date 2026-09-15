/**
 * Vitest global setup.
 *
 * Unit tests run offline, with no market open, in under 10 seconds (CLAUDE.md).
 * Integration tests run only when TEST_DATABASE_URL points at the `test` branch.
 */

import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { parse as parseDotenv } from 'dotenv';

// `process.env.NODE_ENV` is typed read-only; vitest already sets it to 'test',
// this only asserts that assumption loudly if a runner ever changes.
if (process.env.NODE_ENV !== 'test') {
  throw new Error(`Expected NODE_ENV=test in the test runner, got ${process.env.NODE_ENV}`);
}

// `lib/env.ts` deliberately skips .env loading under VITEST, so the guard-rail
// tests stay hermetic. Integration tests still need TEST_DATABASE_URL though,
// so read it out of .env.local here — and ONLY it. Pulling in the whole file
// would put a real AUTH_SECRET into the environment and break the tests that
// assert the app refuses to boot without one.
if (!process.env.TEST_DATABASE_URL) {
  const envFile = resolve(process.cwd(), '.env.local');
  if (existsSync(envFile)) {
    const parsed = parseDotenv(readFileSync(envFile));
    if (parsed.TEST_DATABASE_URL) process.env.TEST_DATABASE_URL = parsed.TEST_DATABASE_URL;
  }
}

// `lib/env.ts` requires a DATABASE_URL, and `lib/db` refuses to run a test
// against a URL that does not contain "test". Integration tests override this
// with TEST_DATABASE_URL; unit tests never open a connection at all.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://tradevector:test@localhost:5432/tradevector_test';

process.env.AUTH_SECRET ??= 'test-secret-not-used-for-anything-real';

// Dev seams must be off unless a test sets them deliberately.
delete process.env.TV_DEV_USER;
delete process.env.TV_FIXED_TIME;
delete process.env.TV_PROVIDER;
delete process.env.TV_SCALE;

// The dev-tools state file is per-run and in the OS temp dir, so no test can
// ever read or clobber the real .dev-state.json in the project root.
process.env.TV_DEV_STATE_FILE = join(tmpdir(), `tv-dev-state-${process.pid}.json`);
try {
  rmSync(process.env.TV_DEV_STATE_FILE, { force: true });
} catch {
  // absent is fine
}
