import { defineConfig } from 'vitest/config';

/**
 * Two projects with different concurrency:
 *
 *  - `unit`: pure logic, no I/O, runs files in parallel. This is what
 *    `npm run verify` and CI exercise — offline, under ten seconds (CLAUDE.md).
 *  - `integration`: real Postgres, TRUNCATEs between tests, so its files MUST
 *    run one at a time or they corrupt each other. Skips itself entirely when
 *    TEST_DATABASE_URL is absent (see tests/integration/helpers.ts).
 *
 * Keying parallelism on TEST_DATABASE_URL does not work here: tests/setup.ts
 * loads that variable after this config has already been evaluated.
 */

const shared = {
  environment: 'node' as const,
  setupFiles: ['tests/setup.ts'],
  testTimeout: 10_000,
};

export default defineConfig({
  resolve: {
    alias: { '@': import.meta.dirname },
  },
  test: {
    projects: [
      {
        test: {
          ...shared,
          name: 'unit',
          include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx', 'lib/**/__tests__/**/*.test.ts'],
        },
        resolve: { alias: { '@': import.meta.dirname } },
      },
      {
        test: {
          ...shared,
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          fileParallelism: false,
          // Network-bound: one Neon round trip per query, ~50–150 ms each. A
          // full reseed in a hook is ~40 round trips plus an argon2 hash.
          // A cold Neon compute adds ~5 s to the first query; a full reseed is ~40 s there.
          testTimeout: 60_000,
          hookTimeout: 90_000,
        },
        resolve: { alias: { '@': import.meta.dirname } },
      },
    ],
  },
});
