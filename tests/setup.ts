/**
 * Vitest global setup.
 *
 * Tests run offline, with no market open, in under 10 seconds (CLAUDE.md).
 * Nothing here may touch the network or a real database.
 */

// `process.env.NODE_ENV` is typed read-only; vitest already sets it to 'test',
// this only asserts that assumption loudly if a runner ever changes.
if (process.env.NODE_ENV !== 'test') {
  throw new Error(`Expected NODE_ENV=test in the test runner, got ${process.env.NODE_ENV}`);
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
