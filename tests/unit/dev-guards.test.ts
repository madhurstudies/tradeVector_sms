import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `assertDevTools()` is the single gate on the /dev page and the JSON API.
 * Vercel runs NODE_ENV=production for both production and preview deployments,
 * so this one check is what keeps the tools off the public internet.
 */

const ORIGINAL = { ...process.env };

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  process.env = { ...ORIGINAL };
  vi.unstubAllEnvs();
});

describe('assertDevTools', () => {
  it('passes in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.DATABASE_URL = 'postgres://user:pass@localhost/tradevector_dev';
    const { assertDevTools, devToolsEnabled } = await import('@/lib/dev/guards');
    expect(devToolsEnabled()).toBe(true);
    expect(() => assertDevTools()).not.toThrow();
  });

  it('passes under the test runner', async () => {
    const { assertDevTools } = await import('@/lib/dev/guards');
    expect(() => assertDevTools()).not.toThrow();
  });

  it('throws in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.DATABASE_URL = 'postgres://user:pass@host/db';
    process.env.AUTH_SECRET = 'a-real-secret';
    const { assertDevTools, devToolsEnabled, DevToolsDisabledError } = await import(
      '@/lib/dev/guards'
    );
    expect(devToolsEnabled()).toBe(false);
    expect(() => assertDevTools()).toThrow(DevToolsDisabledError);
  });
});
