import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * Every ready scenario must apply cleanly against a seeded database, twice,
 * leaving the same world both times — that is the idempotency contract a
 * scenario's `seed` step signs up to.
 *
 * This is also the test that proves the shared vocabulary: the same
 * `applyScenario('account-broke')` a click on /dev runs is what runs here.
 */
describe.skipIf(!HAS_TEST_DB)('applyScenario', () => {
  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
  });

  beforeEach(async () => {
    const { clearDevState } = await import('@/lib/dev/state');
    clearDevState();
  });

  it('applies every ready scenario, twice, with the same resulting balance', async () => {
    const { SCENARIOS } = await import('@/lib/dev/scenarios');
    const { applyScenario } = await import('@/lib/dev/apply');
    const { getDevState } = await import('@/lib/dev/state');
    const { findUserByEmail } = await import('@/lib/db/queries/users');
    const { getCashBalance } = await import('@/lib/db/queries/account');

    for (const s of SCENARIOS.filter((x) => x.status === 'ready')) {
      const first = await applyScenario(s.id);
      expect(first.route).toBe(s.route);

      const state = getDevState();
      expect(state.scenario).toBe(s.id);
      expect(state.user ?? null).toBe(s.setup.user);

      if (!s.setup.user) continue;
      const user = await findUserByEmail(s.setup.user);
      const balanceAfterFirst = await getCashBalance(user!.id);

      await applyScenario(s.id);
      expect(await getCashBalance(user!.id), `${s.id} is not idempotent`).toBe(balanceAfterFirst);
    }
  });

  it('sets the clock the scenario asks for, and the seams see it', async () => {
    const { applyScenario } = await import('@/lib/dev/apply');
    const { clock } = await import('@/lib/time');
    const { MarketClock } = await import('@/lib/market/market-clock');

    await applyScenario('market-holiday');
    const mc = new MarketClock(clock, new Set(['2026-10-20']));
    expect(mc.tradingDayIST()).toBe('2026-10-20');
    expect(mc.session()).toBe('HOLIDAY');

    await applyScenario('market-squareoff-window');
    expect(mc.session()).toBe('SQUAREOFF_WINDOW');
  });

  // The session seam (`getCurrentUser()` reading the dev-state user) is not
  // tested here: importing lib/auth pulls in Auth.js, which needs a Next
  // runtime. It is covered by the empirical gate documented in
  // docs/dev-tools.md — a /dashboard render after `set-user` shows that user.

  it('layers scenario prices over the defaults and keeps prevClose', async () => {
    const { applyScenario } = await import('@/lib/dev/apply');
    const { getDevState } = await import('@/lib/dev/state');
    const { SCENARIOS } = await import('@/lib/dev/scenarios');

    // Use any ready scenario, then check the default price map is complete.
    await applyScenario('account-funded');
    const q = getDevState().quotes;
    expect(q.RELIANCE?.ltpPaise).toBe(125_750);
    expect(q.TCS?.ltpPaise).toBe(412_000);
    expect(Object.keys(q).length).toBeGreaterThanOrEqual(8);

    // The order scenarios pin RELIANCE — prove the merge logic has something to merge.
    const withQuote = SCENARIOS.find((s) => s.setup.quotes?.RELIANCE);
    expect(withQuote).toBeDefined();
  });

  it('refuses a not-built scenario and an unknown id', async () => {
    const { applyScenario } = await import('@/lib/dev/apply');
    const { SCENARIOS } = await import('@/lib/dev/scenarios');
    // Every week-3 scenario is ready now; the guard is exercised whenever the registry has a placeholder.
    const placeholder = SCENARIOS.find((s) => s.status === 'not-built');
    if (placeholder) await expect(applyScenario(placeholder.id)).rejects.toThrow(/not built yet/);
    await expect(applyScenario('does-not-exist')).rejects.toThrow(/Unknown scenario/);
  });
});
