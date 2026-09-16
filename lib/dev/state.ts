/**
 * Dev-tools state — the runtime-mutable form of the three seams.
 *
 * In production the seams are fixed: `TV_FIXED_TIME`, `TV_DEV_USER` and
 * `TV_PROVIDER` are read once by `lib/env.ts` and refused outright. In
 * development they need to change at runtime — "make it Tuesday 10:32, log me
 * in as broke@local, set RELIANCE to ₹1,300" — without restarting the server.
 *
 * Design: ONE process-wide state, persisted to a gitignored JSON file and
 * cached on `globalThis` with an mtime check. Not cookies.
 *
 *  - Zero call-site changes: `clock`, `getCurrentUser()` and the quote provider
 *    consult this on every call; nothing else in the app knows it exists.
 *  - Works identically for React Server Components, Server Actions, Route
 *    Handlers, and a curl session driving the JSON API.
 *  - Survives restarts and Turbopack hot reloads (the file is the truth; the
 *    `globalThis` cache is only an optimisation, invalidated by mtime).
 *  - The Next 16 docs are silent on whether server chunks share a module
 *    graph in `next dev`, so NOTHING here lives in module scope — see
 *    `lib/db/index.ts` for the same pattern protecting the connection pool.
 *
 * Trade-off, deliberate: the browser and curl see the same world. Per-browser
 * isolation would need cookie-scoped clocks and an async `getClock()` at every
 * call site — not worth it for a dev-only tool.
 *
 * Env vars remain the INITIAL DEFAULTS (`npm run dev:market` still works);
 * once the file exists it is the whole state, so a value can be cleared even
 * when the env var is set.
 *
 * Inert in production: reads return env-derived defaults, writes throw.
 */

import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DEFAULT_FIXTURE_PRICES } from '@/lib/db/seed-data';
import { env } from '@/lib/env';

export type DevProvider = 'fixture' | 'yahoo';

export interface DevQuote {
  ltpPaise: number;
  prevClosePaise: number;
  /**
   * ISO instant. Absent → the provider reports "now minus 15 minutes", which
   * mimics Yahoo's delay. Set explicitly to test stale-timestamp handling.
   */
  quoteTime?: string;
  /** The session's opening price, for queued-order fills. Absent → the provider reports prevClose. */
  dayOpenPaise?: number;
}

export interface DevState {
  /** Seed user to act as. Absent → the real Auth.js session path. */
  user?: string;
  /** ISO instant with offset. Absent → the system clock. */
  fixedTime?: string;
  /** Speed multiplier, only meaningful with `fixedTime`. */
  scale?: number;
  provider: DevProvider;
  /** id of the last applied scenario, for the banner and the /dev page. */
  scenario?: string;
  quotes: Record<string, DevQuote>;
}

export type DevStatePatch = Partial<DevState>;

const DEFAULT_FILE = '.dev-state.json';

declare global {
  // `var` is required for a global augmentation; `let`/`const` do not apply.
  var __tvDevState: { file: string; mtimeMs: number; state: DevState } | undefined;
}

/**
 * Where the state lives. Overridable so the test suite never touches the real
 * file — `tests/setup.ts` points it at a per-run temp path.
 */
export function devStateFile(): string {
  return process.env.TV_DEV_STATE_FILE ?? resolve(process.cwd(), DEFAULT_FILE);
}

export function devToolsEnabled(): boolean {
  return !env.isProduction;
}

function defaultQuotes(): Record<string, DevQuote> {
  const out: Record<string, DevQuote> = {};
  for (const [symbol, ltpPaise] of Object.entries(DEFAULT_FIXTURE_PRICES)) {
    // A flat previous close means the dashboard's first paint shows 0.00%
    // change — nothing pretending to be a market move that never happened.
    out[symbol] = { ltpPaise, prevClosePaise: ltpPaise };
  }
  return out;
}

/** What the state is before anything has been written: the env-var seams. */
export function envDefaults(): DevState {
  return {
    user: env.TV_DEV_USER,
    fixedTime: env.TV_FIXED_TIME,
    scale: env.TV_SCALE,
    provider: env.TV_PROVIDER === 'yahoo' ? 'yahoo' : 'fixture',
    quotes: defaultQuotes(),
  };
}

function normalise(raw: unknown): DevState {
  const d = envDefaults();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;

  const quotes: Record<string, DevQuote> = {};
  if (r.quotes && typeof r.quotes === 'object') {
    for (const [symbol, q] of Object.entries(r.quotes as Record<string, unknown>)) {
      if (!q || typeof q !== 'object') continue;
      const qq = q as Record<string, unknown>;
      if (typeof qq.ltpPaise !== 'number' || !Number.isInteger(qq.ltpPaise)) continue;
      quotes[symbol.toUpperCase()] = {
        ltpPaise: qq.ltpPaise,
        prevClosePaise:
          typeof qq.prevClosePaise === 'number' && Number.isInteger(qq.prevClosePaise)
            ? qq.prevClosePaise
            : qq.ltpPaise,
        ...(typeof qq.quoteTime === 'string' ? { quoteTime: qq.quoteTime } : {}),
        ...(typeof qq.dayOpenPaise === 'number' && Number.isInteger(qq.dayOpenPaise) ? { dayOpenPaise: qq.dayOpenPaise } : {}),
      };
    }
  }

  return {
    ...(typeof r.user === 'string' && r.user ? { user: r.user } : {}),
    ...(typeof r.fixedTime === 'string' && r.fixedTime ? { fixedTime: r.fixedTime } : {}),
    ...(typeof r.scale === 'number' && r.scale > 0 ? { scale: r.scale } : {}),
    provider: r.provider === 'yahoo' ? 'yahoo' : 'fixture',
    ...(typeof r.scenario === 'string' && r.scenario ? { scenario: r.scenario } : {}),
    // An empty quotes object in the file means "no fixture prices", which is
    // never useful; fall back to defaults so the provider always has something.
    quotes: Object.keys(quotes).length ? quotes : d.quotes,
  };
}

/**
 * Read the current state. Cheap enough to call from `clock.now()`: one
 * `stat()` per call, and a parse only when the file has changed.
 */
export function getDevState(): DevState {
  if (!devToolsEnabled()) return envDefaults();

  const file = devStateFile();

  let mtimeMs = -1;
  try {
    mtimeMs = statSync(file).mtimeMs;
  } catch {
    // No file yet — env defaults apply.
  }

  // No file: the env vars are the state. Never cached — they are cheap to
  // derive and caching them would pin the process to whatever the env was the
  // first time this ran (which is exactly what a test that stubs env would hit).
  if (mtimeMs < 0) {
    globalThis.__tvDevState = undefined;
    return envDefaults();
  }

  const cached = globalThis.__tvDevState;
  if (cached && cached.file === file && cached.mtimeMs === mtimeMs) {
    return cached.state;
  }

  let state: DevState;
  try {
    state = normalise(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    // A half-written or hand-edited file must not take the dev server down.
    console.error(`[dev] could not parse ${file}; using env defaults`, error);
    state = envDefaults();
  }

  globalThis.__tvDevState = { file, mtimeMs, state };
  return state;
}

/**
 * Merge a patch and persist. `undefined` in the patch DELETES the key — that is
 * how a value is cleared even when the corresponding env var is set.
 */
export function setDevState(patch: DevStatePatch): DevState {
  if (!devToolsEnabled()) {
    throw new Error('Dev state is read-only outside development.');
  }

  const current = getDevState();
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }

  const next = normalise(merged);
  const file = devStateFile();
  writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf8');

  // Update the cache directly so the next read in this process does not even
  // need to stat. The mtime is re-read rather than guessed, because the
  // filesystem's clock is the one that matters for other processes.
  globalThis.__tvDevState = { file, mtimeMs: statSync(file).mtimeMs, state: next };
  return next;
}

/** Back to env defaults: delete the file. */
export function clearDevState(): DevState {
  if (!devToolsEnabled()) {
    throw new Error('Dev state is read-only outside development.');
  }
  const file = devStateFile();
  if (existsSync(file)) unlinkSync(file);
  globalThis.__tvDevState = undefined;
  return getDevState();
}

/** True when anything differs from a plain system-clock, real-session run. */
export function devOverridesActive(state: DevState = getDevState()): boolean {
  if (!devToolsEnabled()) return false;
  return Boolean(state.user || state.fixedTime || state.scenario);
}

/** Short `key=value` parts for the DEV MODE banner. */
export function devOverrideSummary(state: DevState = getDevState()): string[] {
  if (!devToolsEnabled()) return [];
  const parts: string[] = [];
  if (state.user) parts.push(`user=${state.user}`);
  if (state.fixedTime) parts.push(`clock=${state.fixedTime}`);
  if (state.provider !== 'fixture' || state.fixedTime || state.user) {
    parts.push(`data=${state.provider}`);
  }
  if (state.scale) parts.push(`scale=${state.scale}x`);
  if (state.scenario) parts.push(`scenario=${state.scenario}`);
  return parts;
}
