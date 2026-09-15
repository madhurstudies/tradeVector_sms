import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The guard rails from Appendix D §D.4. These protect an irreplaceable trading
 * record, so they get tests of their own.
 *
 * `lib/env.ts` evaluates at import time, so each case resets the module
 * registry and re-imports with a different environment.
 */

const ORIGINAL = { ...process.env };

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe('production refuses dev seams', () => {
  const cases = [
    ['TV_DEV_USER', 'dev-trader@local'],
    ['TV_FIXED_TIME', '2026-09-15T10:32:00+05:30'],
    ['TV_PROVIDER', 'fixture'],
    ['TV_SCALE', '10'],
  ] as const;

  for (const [key, value] of cases) {
    it(`refuses to boot with ${key} set`, async () => {
      vi.stubEnv('NODE_ENV', 'production');
      process.env.DATABASE_URL = 'postgres://user:pass@host/db';
      process.env.AUTH_SECRET = 'a-real-secret';
      process.env[key] = value;

      await expect(import('@/lib/env')).rejects.toThrow(new RegExp(`FATAL: ${key}`));

      vi.unstubAllEnvs();
      delete process.env[key];
    });
  }

  it('refuses to boot without AUTH_SECRET', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.DATABASE_URL = 'postgres://user:pass@host/db';
    delete process.env.AUTH_SECRET;

    await expect(import('@/lib/env')).rejects.toThrow(/AUTH_SECRET is required/);
    vi.unstubAllEnvs();
  });

  it('refuses to boot without DATABASE_URL', async () => {
    delete process.env.DATABASE_URL;
    await expect(import('@/lib/env')).rejects.toThrow(/DATABASE_URL/);
  });
});

describe('development allows dev seams', () => {
  it('boots with every seam set and reports them for the banner', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.DATABASE_URL = 'postgres://user:pass@localhost/tradevector_dev';
    process.env.TV_DEV_USER = 'dev-trader@local';
    process.env.TV_FIXED_TIME = '2026-09-15T10:32:00+05:30';
    process.env.TV_PROVIDER = 'fixture';

    const mod = await import('@/lib/env');
    const dev = await import('@/lib/dev/state');

    expect(mod.env.TV_DEV_USER).toBe('dev-trader@local');
    // The banner reads the dev-tools state, which starts as the env seams.
    expect(dev.devOverridesActive()).toBe(true);
    expect(dev.devOverrideSummary()).toEqual([
      'user=dev-trader@local',
      'clock=2026-09-15T10:32:00+05:30',
      'data=fixture',
    ]);

    vi.unstubAllEnvs();
  });

  it('reports no overrides when none are set', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.DATABASE_URL = 'postgres://user:pass@localhost/tradevector_dev';

    await import('@/lib/env');
    const dev = await import('@/lib/dev/state');
    expect(dev.devOverridesActive()).toBe(false);
    expect(dev.devOverrideSummary()).toEqual([]);

    vi.unstubAllEnvs();
  });

  it('rejects a TV_FIXED_TIME without an offset, which would be ambiguous', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.DATABASE_URL = 'postgres://user:pass@localhost/tradevector_dev';
    process.env.TV_FIXED_TIME = '2026-09-15 10:32';

    await expect(import('@/lib/env')).rejects.toThrow(/TV_FIXED_TIME/);
    vi.unstubAllEnvs();
  });
});

describe('signup policy (Charter §3: not publicly signup-able while serving exchange data)', () => {
  it('is CLOSED in production when no invite code is configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.DATABASE_URL = 'postgres://user:pass@host/db';
    process.env.AUTH_SECRET = 'a-real-secret';
    delete process.env.SIGNUP_INVITE_CODE;

    const mod = await import('@/lib/env');
    expect(mod.signupPolicy()).toBe('closed');
    vi.unstubAllEnvs();
  });

  it('requires the invite code in production when one is configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.DATABASE_URL = 'postgres://user:pass@host/db';
    process.env.AUTH_SECRET = 'a-real-secret';
    process.env.SIGNUP_INVITE_CODE = 'friends-only-2026';

    const mod = await import('@/lib/env');
    expect(mod.signupPolicy()).toBe('invite');
    vi.unstubAllEnvs();
    delete process.env.SIGNUP_INVITE_CODE;
  });

  it('rejects a short invite code rather than accept a guessable one', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.DATABASE_URL = 'postgres://user:pass@host/db';
    process.env.AUTH_SECRET = 'a-real-secret';
    process.env.SIGNUP_INVITE_CODE = 'abc';

    await expect(import('@/lib/env')).rejects.toThrow(/SIGNUP_INVITE_CODE/);
    vi.unstubAllEnvs();
    delete process.env.SIGNUP_INVITE_CODE;
  });

  it('is open in development so the seed users and tests keep working', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.DATABASE_URL = 'postgres://user:pass@localhost/tradevector_dev';
    delete process.env.SIGNUP_INVITE_CODE;

    const mod = await import('@/lib/env');
    expect(mod.signupPolicy()).toBe('open');
    vi.unstubAllEnvs();
  });
});
