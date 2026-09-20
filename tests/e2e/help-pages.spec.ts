import { expect, test, type APIRequestContext } from '@playwright/test';

import { failOnBrowserErrors } from './no-errors';

/** The two explainers behind the "?" links render, are complete, and fit a phone. */

async function dev(request: APIRequestContext, body: Record<string, unknown>) {
  const res = await request.post('/dev/api', { data: body });
  expect(res.ok(), `dev api ${JSON.stringify(body)} → ${res.status()}`).toBe(true);
  return res.json();
}

failOnBrowserErrors();

test.beforeAll(async ({ request }) => {
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
  const { resetTestDb } = await import('../integration/helpers');
  const { seedDatabase } = await import('@/lib/db/seed');
  await resetTestDb();
  await seedDatabase();
  await dev(request, { action: 'clear' });
  await dev(request, { action: 'set-user', email: 'funded@local' });
});

test.afterAll(async ({ request }) => {
  await dev(request, { action: 'clear' }).catch(() => undefined);
});

test('the trade-window explainer covers every setup tag, at desktop and phone width', async ({ page }) => {
  await page.goto('/help/trade-window');
  await expect(page.getByRole('heading', { name: 'Setup, tag by tag' })).toBeVisible();
  for (const name of ['Breakout', 'Pullback', 'Reversal', 'Trend', 'Range', 'Earnings', 'News', 'Other']) {
    await expect(page.locator('dt', { hasText: name }).first()).toBeVisible();
  }
  await expect(page.getByText('Outside market hours')).toBeVisible();
  await expect(page.getByText('Bid / Ask (modelled)')).toBeVisible();
  await page.setViewportSize({ width: 400, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
});

test('the bid/ask explainer: hover a level, send market orders through the book, fits a phone', async ({ page }) => {
  await page.goto('/help/bid-ask');
  await expect(page.getByRole('heading', { name: /Bid, ask and the spread/ })).toBeVisible();
  const playground = page.getByTestId('order-book-playground');
  await expect(playground.getByText('one tick')).toBeVisible();

  await playground.getByRole('button', { name: /will pay up to ₹100.00/ }).hover();
  await expect(playground.getByText(/6 buyers want 310 shares/)).toBeVisible();

  await playground.getByRole('button', { name: 'Buy 500 at market' }).click();
  const result = page.getByTestId('walk-result');
  await expect(result).toContainText('220 at ₹100.05, then 280 at ₹100.10');
  await expect(result).toContainText('average of ₹100.08');
  await expect(result).toContainText('₹39.00 more paid');

  await playground.getByRole('button', { name: 'Sell 3,000 at market' }).click();
  await expect(result).toContainText('less received');
  await playground.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByTestId('walk-result')).toHaveCount(0);

  // The glossary words open on hover.
  await page.getByText('spread', { exact: true }).first().hover();
  await expect(page.getByRole('tooltip').filter({ hasText: 'ask minus bid' })).toBeVisible();

  await page.setViewportSize({ width: 400, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
});

test("the footer's What's new opens the changelog with the latest release on top", async ({ page }) => {
  const { CHANGELOG } = await import('@/lib/changelog');
  await page.goto('/dashboard');
  await page.getByRole('link', { name: "What's new" }).click();
  await expect(page).toHaveURL(/\/changelog/);
  await expect(page.getByRole('heading', { name: "What's new" })).toBeVisible();
  await expect(page.getByText(CHANGELOG[0]!.title)).toBeVisible();
});
