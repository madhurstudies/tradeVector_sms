import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'lib/**/__tests__/**/*.test.ts'],
    // Integration tests share a database; running files in parallel would have
    // them truncating each other's rows mid-test.
    fileParallelism: !process.env.TEST_DATABASE_URL,
    setupFiles: ['tests/setup.ts'],
    // Charter constraint: the whole suite runs offline, in under 10 seconds.
    testTimeout: 10_000,
  },
  resolve: {
    alias: { '@': import.meta.dirname },
  },
});
