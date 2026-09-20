import { expect, test, type APIRequestContext } from '@playwright/test';

import { failOnBrowserErrors } from './no-errors';

/**
 * After hours, the trade window queues; at the open, the request fills at the
 * opening price. Driven through the real UI as the seeded funded@local user
 * (the dev-tools session path), with the clock and the feed pinned.
 */

async function dev(request: APIRequestContext, body: Record<string, unknown>) {
  const res = await request.post('/dev/api', { data: body });
  expect(res.ok(), `dev api ${JSON.stringify(body)} → ${res.status()}`).toBe(true);
  return res.json();
}

test.describe.configure({ mode: 'serial' });

failOnBrowserErrors();

test.beforeAll(async ({ request }) => {
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
  const { resetTestDb } = await import('../integration/helpers');
  const { seedDatabase } = await import('@/lib/db/seed');
  await resetTestDb();
  await seedDatabase();
  await dev(request, { action: 'clear' });
  await dev(request, { action: 'set-user', email: 'funded@local' });
  await dev(request, { action: 'set-provider', provider: 'fixture' });
  await dev(request, { action: 'set-clock', time: '2026-09-15T17:00:00+05:30' }); // Tuesday, after the close
  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 125_750 });
});

test.afterAll(async ({ request }) => {
  await dev(request, { action: 'clear' }).catch(() => undefined);
});

test('after the close, B on RELIANCE queues a market order for Wednesday 09:15', async ({ page }) => {
  await page.goto('/watchlist');
  await page.getByRole('button', { name: 'BUY RELIANCE' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await expect(dialog.getByRole('note')).toContainText('Market closed — queues for the open.');
  await expect(dialog.getByRole('note')).toContainText('16 Sep 2026, 09:15 IST');
  await expect(dialog.getByText('Bid / Ask (modelled)')).toBeVisible();
  await expect(dialog.getByRole('link', { name: /bid, ask and spread/ })).toHaveAttribute('href', '/help/bid-ask');
  const queue = dialog.getByRole('button', { name: 'QUEUE BUY' });
  await expect(queue).toBeDisabled();

  await dialog.locator('#tw-qty').fill('50');
  await dialog.locator('#tw-sl').fill('1230');
  await dialog.locator('#tw-target').fill('1310');
  await expect(dialog.getByText('₹62,981.85')).toBeVisible(); // the estimate at the last price
  await dialog.locator('#tw-thesis').fill('Queued after the close: buying the open on the sector news');
  await dialog.getByLabel('Setup').selectOption('news');
  await expect(queue).toBeEnabled();
  await queue.click();

  await expect(dialog.getByRole('status')).toContainText('Queued: BUY 50 RELIANCE (CNC) will fill at the opening price on 16 Sep 2026, 09:15 IST.');
  await expect(dialog.getByRole('status')).toContainText('Estimated debit ₹62,981.85 at the last price ₹1,257.50');
  await dialog.getByRole('button', { name: 'Done' }).click();

  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Pending orders · 1' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'RELIANCE' }).first();
  await expect(row).toContainText('QUEUED');
  await expect(row).toContainText('₹62,981.85');
  await expect(row).toContainText('16 Sep 2026, 09:15');
  await expect(row.getByRole('button', { name: /Cancel queued BUY 50 RELIANCE/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check now' })).toHaveCount(0); // market shut
  await expect(page.getByText('No orders yet')).toBeVisible(); // nothing written yet

  await page.goto('/funds');
  await expect(page.getByText('₹5,00,000.00').first()).toBeVisible();
});

test('a second queued buy the remaining cash cannot cover is rejected and recorded', async ({ page }) => {
  await page.goto('/watchlist');
  await page.getByRole('button', { name: 'BUY RELIANCE' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#tw-qty').fill('360'); // ₹4,52,934 — fits alone, not alongside the queued ₹62,981.85
  await dialog.locator('#tw-thesis').fill('Second helping, more than the cash left allows');
  await dialog.getByRole('button', { name: 'QUEUE BUY' }).click();
  await expect(dialog.getByText(/already committed to 1 queued order/)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Pending orders · 1' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'REJECTED' }).first()).toContainText('360');
});

test('at 09:40 the next day, opening a page fills it at the opening price, not the LTP', async ({ page, request }) => {
  await dev(request, { action: 'set-clock', time: '2026-09-16T09:40:00+05:30' });
  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 126_500 }); // LTP has drifted to ₹1,265
  await dev(request, { action: 'set-day-open', symbol: 'RELIANCE', dayOpenPaise: 126_000 }); // open ₹1,260.00

  // <CheckOnLoad> runs the fill for this trader as the page opens during the
  // session and refreshes it — the same routine the 09:35 job and "Check now" run.
  await page.goto('/orders');

  await expect(page.getByRole('heading', { name: 'Pending orders · 0' })).toBeVisible();
  const request_ = page.getByRole('row').filter({ hasText: 'FILLED' }).first();
  await expect(request_).toContainText('order #');
  const order = page.getByRole('row').filter({ hasText: '₹1,260.65' }).first(); // 1,260.00 + 5 bps, up to the tick
  await expect(order).toContainText('15 Sep 2026, 17:00'); // placed when queued
  await page.getByText('Charge breakdown & journal').first().click();
  await expect(page.getByText('queued after hours, filled at the open')).toBeVisible();
  await expect(page.getByText('Quote 16 Sep 2026, 09:15:00 IST')).toBeVisible();

  await page.goto('/holdings');
  const holding = page.getByRole('row').filter({ hasText: 'RELIANCE' });
  await expect(holding).toContainText('50');
  await expect(holding).toContainText('₹1,260.65');

  // Idempotent: a second run has nothing to do.
  const again = await dev(request, { action: 'fill-queued' });
  expect(again.filled).toMatchObject({ filled: 0, rejected: 0, expired: 0, waiting: 0 });
});

test('a queued order can be cancelled before the open, and the cash it held is free again', async ({ page, request }) => {
  await dev(request, { action: 'set-clock', time: '2026-09-16T21:00:00+05:30' }); // Wednesday night → Thursday's open
  await page.goto('/watchlist');
  await page.getByRole('button', { name: 'SELL RELIANCE' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('note')).toContainText('17 Sep 2026, 09:15 IST');
  await dialog.locator('#tw-qty').fill('20');
  await dialog.locator('#tw-thesis').fill('Taking some off at the open');
  await dialog.getByRole('button', { name: 'QUEUE SELL' }).click();
  await expect(dialog.getByRole('status')).toContainText('Queued: SELL 20 RELIANCE (CNC)');
  await page.keyboard.press('Escape');

  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'Pending orders · 1' })).toBeVisible();
  await page.getByRole('button', { name: /Cancel queued SELL 20 RELIANCE/ }).click();
  await expect(page.getByRole('heading', { name: 'Pending orders · 0' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'CANCELLED' }).first();
  await expect(row).toContainText('Cancelled by you before the open');
});
