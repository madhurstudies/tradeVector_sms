import { expect, test, type APIRequestContext } from '@playwright/test';

import { failOnBrowserErrors } from './no-errors';

/**
 * Live prices without a reload: Settings → Live prices is a per-browser
 * setting; at its fastest the watchlist, an open trade window and the chart
 * header pick up a new price within a few seconds while the market is live;
 * and nothing polls when the setting is off. As holdings@local, clock pinned
 * inside the session, fixture provider (a price set on /dev/api is the feed).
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
  await dev(request, { action: 'set-user', email: 'holdings@local' });
  await dev(request, { action: 'set-provider', provider: 'fixture' });
  await dev(request, { action: 'set-clock', time: '2026-09-16T12:30:00+05:30' });
  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 125_750 });
});

test.afterAll(async ({ request }) => {
  await dev(request, { action: 'clear' }).catch(() => undefined);
});

test('the setting is on the Settings page, defaults to 15 s, and is remembered by the browser', async ({ page }) => {
  await page.goto('/settings');
  const select = page.getByLabel('Live prices');
  await expect(select).toHaveValue('15');
  await select.selectOption('5');
  await page.reload();
  await expect(page.getByLabel('Live prices')).toHaveValue('5');
  expect(await page.evaluate(() => window.localStorage.getItem('tv.refreshSec'))).toBe('5');
});

test('at 5 s the watchlist row, the open trade window and the chart header follow a price change with no reload', async ({ page, request }) => {
  await page.addInitScript(() => window.localStorage.setItem('tv.refreshSec', '5')); // each test is a fresh browser context
  await page.goto('/watchlist');
  const row = page.getByRole('listitem').filter({ hasText: 'RELIANCE' });
  await expect(row).toContainText('₹1,257.50');
  await row.getByRole('button', { name: 'BUY RELIANCE' }).click();
  const window_ = page.getByRole('dialog');
  await expect(window_).toContainText('₹1,257.50');

  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 126_000 });
  await expect(row).toContainText('₹1,260.00', { timeout: 15_000 });
  await expect(window_).toContainText('₹1,260.00'); // the open window took the launcher's fresh props
  await expect(window_).toContainText('₹1,260.65'); // and re-priced the fill: LTP + 5 bps, on the tick

  await page.goto('/chart');
  const panel = page.getByTestId('chart-panel');
  await expect(panel).toContainText('₹1,260.00');
  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 125_000 });
  await expect(panel).toContainText('₹1,250.00', { timeout: 15_000 });
});

test('off means off: no refresh, the old price stays until a reload', async ({ page, request }) => {
  await page.goto('/settings');
  await page.getByLabel('Live prices').selectOption('0');
  await page.goto('/watchlist');
  const row = page.getByRole('listitem').filter({ hasText: 'RELIANCE' });
  await expect(row).toContainText('₹1,250.00');
  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 124_000 });
  await page.waitForTimeout(8_000);
  await expect(row).toContainText('₹1,250.00');
  await page.reload();
  await expect(row).toContainText('₹1,240.00');
});
