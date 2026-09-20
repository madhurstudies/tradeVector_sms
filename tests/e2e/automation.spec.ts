import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { failOnBrowserErrors } from './no-errors';

/**
 * The automation block in a real browser, scenario by scenario: limit orders
 * from the window, a resting limit filling on a bar, a stop and a target
 * exiting a position without the trader, the 15:20 square-off with its
 * penalty, plan edits recorded, a corporate action recorded and applied,
 * and the Analytics page over the closes that result. Each test applies a
 * `lib/dev/scenarios.ts` world through /dev/api, exactly as "Test now" does.
 */

async function dev(request: APIRequestContext, body: Record<string, unknown>) {
  const res = await request.post('/dev/api', { data: body });
  expect(res.ok(), `dev api ${JSON.stringify(body)} → ${res.status()}`).toBe(true);
  return res.json();
}

async function scenario(request: APIRequestContext, id: string) {
  await dev(request, { action: 'apply-scenario', id });
}

async function openBreakdown(page: Page, rowText: string | RegExp) {
  const row = page.getByRole('row').filter({ hasText: rowText }).first();
  await expect(row).toBeVisible();
  await row.locator('xpath=following-sibling::tr[1]').locator('summary').click(); // 'Charge breakdown & journal' or 'Journal'; the panel's own 'Journal' heading is in the DOM too
}

failOnBrowserErrors();

test.describe.configure({ mode: 'serial' });

// A fresh world per scenario, as "Test now" and the integration tests have: the
// fills of one scenario would otherwise merge into the next one's position.
test.beforeEach(async ({ request }) => {
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
  const { resetTestDb } = await import('../integration/helpers');
  const { seedDatabase } = await import('@/lib/db/seed');
  await resetTestDb();
  await seedDatabase();
  await dev(request, { action: 'clear' });
});

test.afterAll(async ({ request }) => {
  await dev(request, { action: 'clear' }).catch(() => undefined);
});

test('a limit order rests from the window, sits under Pending orders, and a marketable one fills at once', async ({ page, request }) => {
  await scenario(request, 'order-limit-resting');
  await page.goto('/watchlist');
  await page.getByRole('button', { name: 'BUY RELIANCE' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'LMT' }).click();
  await dialog.locator('#tw-qty').fill('50');

  await dialog.locator('#tw-limit').fill('1250.02');
  await expect(dialog.getByText('Limit price must be a multiple of ₹0.05 at this price')).toBeVisible();
  await dialog.locator('#tw-limit').fill('1250');
  await expect(dialog.getByText('rests until the price falls to it')).toBeVisible();
  await expect(dialog.getByText('Fill price (your limit, no slippage)')).toBeVisible();
  await expect(dialog.getByText('₹1,250.00').first()).toBeVisible();
  const submit = dialog.getByRole('button', { name: 'BUY LIMIT' });
  await expect(submit).toBeDisabled();
  await dialog.locator('#tw-thesis').fill('Bidding the pullback to 1,250 support');
  await submit.click();
  await expect(dialog.getByRole('status')).toContainText('Limit order resting: BUY 50 RELIANCE (CNC) at ₹1,250.00, good for the session until 15:30 today');
  await page.keyboard.press('Escape');

  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Pending orders · 1' })).toBeVisible();
  const pending = page.getByRole('row').filter({ hasText: 'LMT ₹1,250.00' }).first();
  await expect(pending).toContainText('at the limit, no slippage');
  await expect(pending).toContainText('when the price reaches it');
  await expect(pending.getByRole('button', { name: /Cancel queued BUY 50 RELIANCE/ })).toBeVisible();

  // Marketable: the limit is above the market fill, so it fills now at the better price.
  await page.goto('/watchlist');
  await page.getByRole('button', { name: 'BUY RELIANCE' }).click();
  await dialog.getByRole('radio', { name: 'LMT' }).click();
  await dialog.locator('#tw-qty').fill('50');
  await dialog.locator('#tw-limit').fill('1260');
  await expect(dialog.getByText('past the price — fills at once')).toBeVisible();
  await dialog.locator('#tw-thesis').fill('Taking it here, capped at 1,260');
  await dialog.getByRole('button', { name: 'BUY', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Bought 50 RELIANCE @ ₹1,258.15 (CNC, limit)');
  await page.keyboard.press('Escape');
  await page.goto('/orders');
  const filled = page.getByRole('row').filter({ hasText: 'LIMIT' }).filter({ hasText: 'FILLED' }).first();
  await expect(filled).toContainText('at ₹1,260.00');
  await expect(filled).toContainText('₹1,258.15');
});

test('a resting limit fills on the first bar that reaches it, when a page opens during the session', async ({ page, request }) => {
  await scenario(request, 'order-limit-fills-on-bar');
  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Pending orders · 0' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'FILLED' }).filter({ hasText: 'order #' }).first()).toBeVisible();
  const order = page.getByRole('row').filter({ hasText: /LIMIT\s*at ₹1,250\.00/ }).first(); // regex: a string filter is case-insensitive and would take the expired request's "at the limit"; the limit sits in its own div
  await expect(order).toContainText('16 Sep 2026, 10:00'); // placed at 10:00, filled on a later bar
  await openBreakdown(page, /LIMIT.*₹1,250\.00|₹1,250\.00.*LIMIT/);
  await expect(page.getByText('decided on the bar, filled at the limit with no slippage')).toBeVisible();
  await expect(page.getByText(/Bar 16 Sep 2026, 10:13:00 IST/)).toBeVisible();

  await page.goto('/holdings');
  const holding = page.getByRole('row').filter({ hasText: 'RELIANCE' });
  await expect(holding).toContainText('₹1,250.00');
  await expect(holding).toContainText('SL ₹1,230.00');
  const again = await dev(request, { action: 'automate' });
  expect(again.automation).toMatchObject({ limitsFilled: 0 });
});

test('a stop loss is hit on a bar: opening Holdings exits the position without the trader', async ({ page, request }) => {
  await scenario(request, 'automation-stop-hit');
  await page.goto('/holdings');
  await expect(page.getByRole('row').filter({ hasText: 'TCS' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'RELIANCE' })).toHaveCount(0); // gone: the check ran on load and refreshed

  await page.goto('/orders');
  const exit = page.getByRole('row').filter({ hasText: 'SL_M' }).first();
  await expect(exit).toContainText('SELL');
  await expect(exit).toContainText('₹1,223.10'); // the 09:46 bar's open gapped through the stop: the open less 5 bps, rounded down
  await openBreakdown(page, /SL_M/);
  await expect(page.getByText('stop loss hit — decided on the bar, filled like a market order')).toBeVisible();
  await expect(page.getByText(/Bar 16 Sep 2026, 09:46:00 IST/)).toBeVisible();
  await expect(page.getByText(/Stop loss ₹1,230\.00 hit on the 09:46 bar/)).toBeVisible();

  await page.goto('/dashboard');
  await expect(page.getByText('-₹1,905.48').first()).toBeVisible();
  await dev(request, { action: 'automate' }); // global — it may act on other seeded accounts (intraday@local's ITC), so idempotency is this trader's rows
  await page.goto('/orders');
  await expect(page.getByRole('row').filter({ hasText: 'SL_M' })).toHaveCount(1);
});

test('the Analytics page reads the closes: the one number, the stop-hit exit, the cost share', async ({ page, request }) => {
  await scenario(request, 'automation-stop-hit');
  await page.goto('/holdings');
  await expect(page.getByRole('row').filter({ hasText: 'RELIANCE' })).toHaveCount(0); // the stop hit on load: one closed position
  await page.goto('/analytics');
  await expect(page.getByText('Net expectancy:')).toBeVisible();
  await expect(page.getByText('-₹1,905.48 per trade')).toBeVisible();
  await expect(page.getByText('across 1 closed position')).toBeVisible();
  await expect(page.getByText('Stop hit')).toBeVisible(); // how positions ended
  await expect(page.getByRole('button', { name: 'Recompute' })).toBeVisible();
  await page.getByRole('button', { name: 'Recompute' }).click();
  await expect(page.getByText('Net expectancy:')).toBeVisible();
  await page.setViewportSize({ width: 400, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
});

test('a target is hit on a bar: exits exactly at the target, no slippage', async ({ page, request }) => {
  await scenario(request, 'automation-target-hit');
  await page.goto('/holdings');
  await expect(page.getByRole('row').filter({ hasText: 'RELIANCE' })).toHaveCount(0);
  await page.goto('/orders');
  const exit = page.getByRole('row').filter({ hasText: 'LIMIT' }).filter({ hasText: 'SELL' }).first();
  await expect(exit).toContainText('at ₹1,310.00');
  await expect(exit).toContainText('₹1,310.00');
  await page.goto('/dashboard');
  await expect(page.getByText('+₹2,434.34').first()).toBeVisible();
});

test('an MIS position left open at the close is squared off at the 15:20 bar with the penalty', async ({ page, request }) => {
  await scenario(request, 'automation-squareoff');
  await page.goto('/positions');
  const itc = page.getByRole('row').filter({ hasText: 'ITC' });
  await expect(itc).toBeVisible();
  await expect(itc).toContainText('stop widened'); // the seed removed the plan
  const r = await dev(request, { action: 'automate' });
  expect(r.automation).toMatchObject({ squaredOff: 1 });
  await page.reload();
  await expect(page.getByText('No open intraday positions')).toBeVisible();

  await page.goto('/orders');
  const exit = page.getByRole('row').filter({ hasText: 'ITC' }).filter({ hasText: 'SELL' }).first();
  await expect(exit).toContainText('₹432.90');
  await openBreakdown(page, /ITC.*SELL|SELL.*ITC/);
  await expect(page.getByText('decided on the bar (auto square-off at 15:20)')).toBeVisible();
  await expect(page.getByText('Auto square-off penalty (₹50 + GST)')).toBeVisible();
  await expect(page.getByText('₹59.00').first()).toBeVisible();
  await expect(page.getByText(/Auto square-off: MIS position not closed by 15:20 on 2026-09-15/)).toBeVisible();
  await page.goto('/funds');
  await expect(page.getByText(/incl\. ₹59\.00 square-off penalty/)).toBeVisible();
  await dev(request, { action: 'automate' }); // global; idempotency is this trader's rows
  await page.goto('/orders');
  await expect(page.getByRole('row').filter({ hasText: 'ITC' }).filter({ hasText: 'SELL' })).toHaveCount(1);
});

test('editing the plan after entry is recorded; widening the stop is marked; nonsense is refused', async ({ page, request }) => {
  await scenario(request, 'positions-plan-edit');
  await page.goto('/holdings');
  const row = page.getByRole('row').filter({ hasText: 'RELIANCE' });
  await row.getByRole('button', { name: 'edit plan' }).click();
  const form = row.locator('form');
  await form.getByPlaceholder('none').first().fill('1240');
  await form.getByPlaceholder('none').nth(1).fill('1320');
  await form.getByPlaceholder(/Why\?/).fill('trailing');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByText('Plan updated (stoploss, target) — recorded.')).toBeVisible();
  await expect(row).toContainText('SL ₹1,240.00');
  await expect(row).toContainText('target ₹1,320.00');
  await expect(row).not.toContainText('stop widened');

  await row.getByRole('button', { name: 'edit plan' }).click();
  await row.locator('form').getByPlaceholder('none').first().fill('1220');
  await row.locator('form').getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('stop widened');

  await row.getByRole('button', { name: 'edit plan' }).click();
  await row.locator('form').getByPlaceholder('none').first().fill('1300');
  await row.locator('form').getByRole('button', { name: 'Save' }).click();
  await expect(row.getByText('Stop loss must be below the current price')).toBeVisible();
  await row.locator('form').getByRole('button', { name: 'Cancel' }).click();

  // The automation judges the new plan from the NEXT bar: with the clock pinned there is none, so
  // move to the next day with RELIANCE at ₹1,210 — its bars go through the 1,220 stop.
  await dev(request, { action: 'set-clock', time: '2026-09-16T12:30:00+05:30' });
  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 121_000 });
  await page.reload(); // the check runs on load: the clock moved past the 45 s throttle
  await expect(page.getByRole('row').filter({ hasText: 'RELIANCE' })).toHaveCount(0);
});

test('a suspicious overnight gap is flagged; recording the split rescales the holding; a dividend credits the ledger', async ({ page, request }) => {
  await scenario(request, 'corporate-action-split');
  await page.goto('/holdings');
  const row = page.getByRole('row').filter({ hasText: 'RELIANCE' });
  await expect(row).toContainText('-₹31,470.00'); // gross: 50 × (628.75 − 1,258.15)
  await expect(row.getByText(/gap -49\.98% — split\?/)).toBeVisible();
  await row.getByRole('link', { name: /gap .* split\?/ }).click();
  await expect(page).toHaveURL(/\/settings\/corporate-actions/);

  await page.locator('#ca-scrip').selectOption({ label: await page.locator('#ca-scrip option', { hasText: 'RELIANCE' }).first().textContent() ?? '' });
  await page.locator('#ca-type').selectOption('SPLIT');
  await page.locator('#ca-from').fill('1');
  await page.locator('#ca-to').fill('2');
  await page.locator('#ca-exdate').fill('2026-09-16');
  await page.getByRole('button', { name: /record/i }).click();
  await expect(page.getByRole('status')).toContainText('Recorded and applied: 1 open position rescaled.');
  await expect(page.getByRole('row').filter({ hasText: 'Split 1:2' })).toContainText('manual');

  await page.goto('/holdings');
  await expect(row).toContainText('100');
  await expect(row).toContainText('₹629.08');
  await expect(row).toContainText('SL ₹615.00');
  await expect(row.getByText(/split\?/)).toHaveCount(0);

  await page.goto('/settings/corporate-actions');
  await page.locator('#ca-scrip').selectOption({ label: await page.locator('#ca-scrip option', { hasText: 'RELIANCE' }).first().textContent() ?? '' });
  await page.locator('#ca-type').selectOption('DIVIDEND');
  await page.locator('#ca-amount').fill('5.50');
  await page.locator('#ca-exdate').fill('2026-09-16');
  await page.getByRole('button', { name: /record/i }).click();
  await expect(page.getByRole('status')).toContainText('credited');
  await page.goto('/funds');
  await expect(page.getByText('DIVIDEND').first()).toBeVisible();
  await expect(page.getByText('₹550.00').first()).toBeVisible();

  // The same split again is refused; a nonsense split is refused.
  await page.goto('/settings/corporate-actions');
  await page.locator('#ca-scrip').selectOption({ label: await page.locator('#ca-scrip option', { hasText: 'RELIANCE' }).first().textContent() ?? '' });
  await page.locator('#ca-type').selectOption('SPLIT');
  await page.locator('#ca-from').fill('1');
  await page.locator('#ca-to').fill('2');
  await page.locator('#ca-exdate').fill('2026-09-16');
  await page.getByRole('button', { name: /record/i }).click();
  await expect(page.getByText('RELIANCE already has a split on 2026-09-16 on file')).toBeVisible(); // not getByRole('alert'): Next's route announcer is one too
  await page.locator('#ca-to').fill('1');
  await page.locator('#ca-exdate').fill('2026-09-17');
  await page.getByRole('button', { name: /record/i }).click();
  await expect(page.getByText('A split turns one share into more than one')).toBeVisible();
});
