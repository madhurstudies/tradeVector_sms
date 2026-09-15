import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `lib/dev/state.ts` is the runtime-mutable form of the three seams. These
 * tests pin down the semantics the clock, session and quote provider rely on:
 * env vars are initial defaults, the file is the whole state once written,
 * `undefined` in a patch deletes a key, and production is inert.
 *
 * Each case gets its own temp file and a fresh module registry, because the
 * module caches on `globalThis` and reads `env` at import time.
 */

const ORIGINAL = { ...process.env };
let file: string;

beforeEach(() => {
  vi.resetModules();
  file = join(tmpdir(), `tv-dev-state-test-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  process.env.TV_DEV_STATE_FILE = file;
  globalThis.__tvDevState = undefined;
});

afterEach(() => {
  rmSync(file, { force: true });
  globalThis.__tvDevState = undefined;
  process.env = { ...ORIGINAL };
});

async function load() {
  return import('@/lib/dev/state');
}

describe('defaults before anything is written', () => {
  it('reflects the env-var seams', async () => {
    process.env.TV_DEV_USER = 'funded@local';
    process.env.TV_FIXED_TIME = '2026-09-15T10:32:00+05:30';
    process.env.TV_PROVIDER = 'fixture';

    const { getDevState } = await load();
    const s = getDevState();

    expect(s.user).toBe('funded@local');
    expect(s.fixedTime).toBe('2026-09-15T10:32:00+05:30');
    expect(s.provider).toBe('fixture');
    expect(existsSync(file)).toBe(false); // reading never creates the file
  });

  it('seeds fixture prices for every seed instrument', async () => {
    const { getDevState } = await load();
    const { SEED_INSTRUMENTS } = await import('@/lib/db/seed-data');

    const s = getDevState();
    for (const { symbol } of SEED_INSTRUMENTS) {
      expect(s.quotes[symbol]?.ltpPaise).toBeGreaterThan(0);
      // A flat previous close: no invented market move on first paint.
      expect(s.quotes[symbol]?.prevClosePaise).toBe(s.quotes[symbol]?.ltpPaise);
    }
    expect(s.quotes.RELIANCE?.ltpPaise).toBe(125_750); // the charter's worked example
  });

  it('is system clock, no user, fixture provider when nothing is set', async () => {
    const { getDevState } = await load();
    const s = getDevState();
    expect(s.user).toBeUndefined();
    expect(s.fixedTime).toBeUndefined();
    expect(s.provider).toBe('fixture');
  });
});

describe('writes', () => {
  it('persists a patch and reads it back', async () => {
    const { getDevState, setDevState } = await load();

    setDevState({ user: 'broke@local', fixedTime: '2026-09-19T11:00:00+05:30' });

    expect(existsSync(file)).toBe(true);
    const s = getDevState();
    expect(s.user).toBe('broke@local');
    expect(s.fixedTime).toBe('2026-09-19T11:00:00+05:30');
  });

  it('deletes a key when the patch value is undefined — even if the env var is set', async () => {
    // This is what lets you switch OFF the dev user to test the real login
    // form while `npm run dev:market` still has TV_DEV_USER in the environment.
    process.env.TV_DEV_USER = 'dev-trader@local';
    const { getDevState, setDevState } = await load();

    expect(getDevState().user).toBe('dev-trader@local');
    setDevState({ user: undefined });
    expect(getDevState().user).toBeUndefined();
  });

  it('merges quotes rather than replacing the whole map', async () => {
    const { getDevState, setDevState } = await load();
    const before = getDevState().quotes;

    setDevState({ quotes: { ...before, RELIANCE: { ltpPaise: 130_000, prevClosePaise: 125_750 } } });

    const after = getDevState().quotes;
    expect(after.RELIANCE?.ltpPaise).toBe(130_000);
    expect(after.TCS?.ltpPaise).toBe(before.TCS?.ltpPaise);
  });

  it('writes valid, human-editable JSON', async () => {
    const { setDevState } = await load();
    setDevState({ scenario: 'account-broke' });
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { scenario: string };
    expect(parsed.scenario).toBe('account-broke');
  });
});

describe('cache invalidation', () => {
  it('picks up an external edit to the file by mtime', async () => {
    const { getDevState, setDevState } = await load();
    setDevState({ user: 'funded@local' });
    expect(getDevState().user).toBe('funded@local');

    // Simulate another process (or a hand edit) rewriting the file. Wait a
    // tick so the mtime is guaranteed to differ on coarse filesystems.
    await new Promise((r) => setTimeout(r, 15));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, JSON.stringify({ user: 'empty@local', provider: 'fixture', quotes: {} }));

    expect(getDevState().user).toBe('empty@local');
  });

  it('survives a corrupt file by falling back to defaults', async () => {
    const { getDevState } = await load();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, '{ this is not json');

    const s = getDevState();
    expect(s.provider).toBe('fixture');
    expect(s.user).toBeUndefined();
  });

  it('uppercases quote symbols on read so lookups are case-insensitive', async () => {
    const { getDevState } = await load();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(
      file,
      JSON.stringify({ provider: 'fixture', quotes: { reliance: { ltpPaise: 100, prevClosePaise: 100 } } }),
    );
    expect(getDevState().quotes.RELIANCE?.ltpPaise).toBe(100);
  });
});

describe('clearDevState', () => {
  it('removes the file and returns to env defaults', async () => {
    process.env.TV_DEV_USER = 'dev-trader@local';
    const { getDevState, setDevState, clearDevState } = await load();

    setDevState({ user: 'broke@local' });
    expect(getDevState().user).toBe('broke@local');

    clearDevState();
    expect(existsSync(file)).toBe(false);
    expect(getDevState().user).toBe('dev-trader@local');
  });
});

describe('production is inert', () => {
  it('reads env defaults and refuses writes', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.DATABASE_URL = 'postgres://user:pass@host/db';
    process.env.AUTH_SECRET = 'a-real-secret';

    const { getDevState, setDevState, clearDevState, devToolsEnabled } = await load();

    expect(devToolsEnabled()).toBe(false);
    expect(getDevState().user).toBeUndefined();
    expect(() => setDevState({ user: 'x' })).toThrow(/read-only outside development/);
    expect(() => clearDevState()).toThrow(/read-only outside development/);
    expect(existsSync(file)).toBe(false);

    vi.unstubAllEnvs();
  });
});
