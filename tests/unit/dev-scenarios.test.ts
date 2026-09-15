import { describe, expect, it } from 'vitest';

import { SEED_INSTRUMENTS, SEED_USER_EMAILS } from '@/lib/db/seed-data';
import {
  FEATURE_LABELS,
  SCENARIOS,
  focusScenarios,
  getScenario,
  resolveScenarioTime,
  scenariosByFeature,
} from '@/lib/dev/scenarios';
import { TIME_PRESETS } from '@/lib/time/presets';

/**
 * The registry is data that other code trusts: ids end up in URLs and the
 * banner, users must exist in the seed, routes must be routes. A typo here
 * would surface as a confusing runtime error on the /dev page, so it is
 * caught here instead.
 */
describe('scenario registry', () => {
  it('has unique, kebab-case ids', () => {
    const ids = SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('only references seed users that exist (or null for the real session)', () => {
    for (const s of SCENARIOS) {
      if (s.setup.user === null) continue;
      expect(SEED_USER_EMAILS, `${s.id} references ${s.setup.user}`).toContain(s.setup.user);
    }
  });

  it('only references seed instruments in quotes', () => {
    const symbols = new Set<string>(SEED_INSTRUMENTS.map((i) => i.symbol));
    for (const s of SCENARIOS) {
      for (const sym of Object.keys(s.setup.quotes ?? {})) {
        expect(symbols, `${s.id} quotes ${sym}`).toContain(sym);
      }
    }
  });

  it('uses valid time presets or parseable instants', () => {
    for (const s of SCENARIOS) {
      const t = s.setup.time;
      if (!t) continue;
      const resolved = resolveScenarioTime(t);
      expect(resolved, `${s.id} time ${t}`).toBeDefined();
      expect(Number.isNaN(new Date(resolved!).getTime()), `${s.id} time ${t}`).toBe(false);
    }
  });

  it('lands on an absolute route', () => {
    for (const s of SCENARIOS) expect(s.route, s.id).toMatch(/^\//);
  });

  it('gives every scenario at least one thing to check', () => {
    for (const s of SCENARIOS) expect(s.expect.length, s.id).toBeGreaterThan(0);
  });

  it('labels every feature that is used', () => {
    for (const s of SCENARIOS) expect(FEATURE_LABELS[s.feature], s.id).toBeTruthy();
  });

  it('covers every market session preset with a ready scenario', () => {
    const readyTimes = new Set(
      SCENARIOS.filter((s) => s.feature === 'market-state' && s.status === 'ready').map(
        (s) => s.setup.time,
      ),
    );
    for (const preset of Object.keys(TIME_PRESETS)) {
      expect(readyTimes, `no market-state scenario for preset ${preset}`).toContain(preset);
    }
  });

  it('only shows built scenarios under "Now testing"', () => {
    const focus = focusScenarios();
    expect(focus.length).toBeGreaterThan(0);
    for (const s of focus) expect(s.status).toBe('ready');
  });

  it('looks up by id and groups by feature', () => {
    expect(getScenario('account-broke')?.setup.user).toBe('broke@local');
    expect(getScenario('nope')).toBeUndefined();
    const grouped = scenariosByFeature();
    expect(grouped.get('market-state')?.length).toBe(8);
  });
});

describe('resolveScenarioTime', () => {
  it('maps a preset key to its instant', () => {
    expect(resolveScenarioTime('holiday')).toBe(TIME_PRESETS.holiday);
  });
  it('passes an instant through', () => {
    expect(resolveScenarioTime('2026-09-15T10:32:00+05:30')).toBe('2026-09-15T10:32:00+05:30');
  });
  it('is undefined for the system clock', () => {
    expect(resolveScenarioTime(undefined)).toBeUndefined();
  });
});
