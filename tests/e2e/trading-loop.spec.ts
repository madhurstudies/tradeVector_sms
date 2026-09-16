import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { failOnBrowserErrors } from './no-errors';

/**
 * The whole v0.1 loop through the real UI, in one browser session:
 * register → log in → fund → watchlist → BUY in the trade window → holdings
 * → SELL from the row → the five numbers → history → export → settings.
 *
 * The world is the `midSession` fixture (RELIANCE ₹1,257.50), so every number
 * asserted here is the same hand calculation the unit and integration tests
 * use — the point is that the BUTTONS produce them.
 */

const EMAIL = `e2e-${Date.now()}@example.com`;
const PASSWORD = 'correct-horse-battery-staple';

async function dev(request: APIRequestContext, body: Record<string, unknown>) {
  const res = await request.post('/dev/api', { data: body });
  expect(res.ok(), `dev api ${JSON.stringify(body)} → ${res.status()}`).toBe(true);
  return res.json();
}

test.describe.configure({ mode: 'serial' });

failOnBrowserErrors();

test.beforeAll(async ({ request }) => {
  // A clean, seeded test database. Runs in this process against the same URL the server uses.
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
  const { resetTestDb } = await import('../integration/helpers');
  const { seedDatabase } = await import('@/lib/db/seed');
  await resetTestDb();
  await seedDatabase();

  // The real session path (no dev user), a frozen mid-session clock, fixture prices.
  await dev(request, { action: 'clear' });
  await dev(request, { action: 'set-user', email: null });
  await dev(request, { action: 'set-clock', time: '2026-09-16T12:30:00+05:30' });
  await dev(request, { action: 'set-provider', provider: 'fixture' });
});

test.afterAll(async ({ request }) => {
  await dev(request, { action: 'clear' }).catch(() => undefined);
});

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(EMAIL);
  await page.getByLabel(/^password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /log in|sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/); // the redirect must land before the next goto, or it races it
}

async function openTradeWindow(page: Page, label: string) {
  await page.getByRole('button', { name: label }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('register and log in through the real forms', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel(/name/i).first().fill('E2E Trader');
  await page.getByLabel(/email/i).fill(EMAIL);
  await page.getByLabel(/^password/i).fill(PASSWORD);
  await page.getByLabel(/confirm/i).fill(PASSWORD);
  await page.getByRole('button', { name: /create|register|sign up/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole('heading', { name: /E2E Trader/ })).toBeVisible();

  // Out and back in, so the login form is exercised too.
  await page.getByRole('button', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel(/email/i).fill(EMAIL);
  await page.getByLabel(/^password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /log in|sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText('no trades yet')).toBeVisible();
});

test('fund the account and add RELIANCE to the watchlist', async ({ page }) => {
  await login(page);

  await page.goto('/funds');
  await page.locator('#deposit-amount').fill('500000');
  await page.getByRole('button', { name: 'Add funds' }).click();
  await expect(page.getByRole('status')).toContainText('Added ₹5,00,000.00. Balance ₹5,00,000.00.');

  await page.goto('/watchlist');
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  await page.getByLabel('Search instruments').fill('reliance');
  await page.getByRole('button', { name: 'Add' }).first().click();
  const row = page.getByRole('listitem').filter({ hasText: 'RELIANCE' });
  await expect(row).toContainText('₹1,257.50');
  await expect(row).toContainText('DELAYED');
  await expect(row.getByRole('button', { name: 'BUY RELIANCE' })).toBeVisible();
});

test('BUY 50 RELIANCE in the trade window: the §13 numbers, then the fill', async ({ page }) => {
  await login(page);
  await page.goto('/watchlist');

  const dialog = await openTradeWindow(page, 'BUY RELIANCE');
  await expect(dialog.getByRole('link', { name: /every field in this window/ })).toHaveAttribute('href', '/help/trade-window');
  const buy = dialog.getByRole('button', { name: 'BUY', exact: true });
  await expect(buy).toBeDisabled(); // no thesis yet

  await dialog.locator('#tw-qty').fill('50');
  await dialog.locator('#tw-sl').fill('1230');
  await dialog.locator('#tw-target').fill('1310');
  await expect(dialog.getByText('1 : 1.84')).toBeVisible(); // from the fill (1,258.15), not the LTP — the mockup's 1.91
  await expect(dialog.getByText('₹1,258.15').first()).toBeVisible(); // fill
  await expect(dialog.getByText('₹62,907.50')).toBeVisible(); // order value
  await expect(dialog.getByText('₹74.35')).toBeVisible(); // charges
  await expect(dialog.getByText('₹63.00')).toBeVisible(); // STT to the rupee
  await expect(dialog.getByText('₹62,981.85')).toBeVisible(); // total debit

  await dialog.locator('#tw-thesis').fill('Breakout above 1250 resistance on volume');
  await dialog.getByLabel('Setup').selectOption('breakout');
  await dialog.getByLabel('Feeling').selectOption('calm');
  await dialog.getByRole('radio', { name: '4 of 5' }).click();
  await expect(buy).toBeEnabled();
  await buy.click();

  await expect(dialog.getByRole('status')).toContainText('Bought 50 RELIANCE @ ₹1,258.15 (CNC). Charges ₹74.35. Cash ₹4,37,018.15.');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  await page.goto('/holdings');
  const row = page.getByRole('row').filter({ hasText: 'RELIANCE' });
  await expect(row).toContainText('50');
  await expect(row).toContainText('₹1,258.15');
  await expect(row).toContainText('-₹32.50'); // the entry slip, at the same LTP
  await expect(row).toContainText('SL ₹1,230.00 (-2.19%)');

  await page.goto('/funds');
  await expect(page.getByText('Charges on BUY 50 RELIANCE @ ₹1,258.15 (CNC)')).toBeVisible();
  await expect(page.getByText('₹4,37,018.15').first()).toBeVisible();
});

test('SELL from the Holdings row at ₹1,300: net P&L to the paisa, then the five numbers', async ({ page, request }) => {
  await login(page);

  await dev(request, { action: 'set-price', symbol: 'RELIANCE', ltpPaise: 130_000 });
  await page.goto('/holdings');
  const row = page.getByRole('row').filter({ hasText: 'RELIANCE' });
  await expect(row).toContainText('+₹2,092.50'); // what a broker shows
  await expect(row).toContainText('+₹1,902.89'); // what you would bank

  const dialog = await openTradeWindow(page, 'Close RELIANCE CNC');
  await expect(dialog.locator('#tw-qty')).toHaveValue('50');
  await expect(dialog.getByText('you hold 50 (CNC)')).toBeVisible();
  await expect(dialog.getByText('₹1,299.35').first()).toBeVisible(); // sell fill, rounded down (also the modelled bid)
  await expect(dialog.getByText('₹15.34')).toBeVisible(); // DP on the first sell of the day
  await expect(dialog.getByText('Exit reason')).toBeVisible();
  await dialog.locator('#tw-thesis').fill('Target zone reached, taking the whole lot off');
  await dialog.getByLabel('Feeling now').selectOption('confident');
  await dialog.getByLabel('early exit').check();
  await dialog.locator('#tw-lesson').fill('Let the second half run next time');
  await dialog.getByRole('button', { name: 'SELL', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Sold 50 RELIANCE @ ₹1,299.35 (CNC).');
  await expect(dialog.getByRole('status')).toContainText('Position closed — net P&L +₹1,902.89 after all charges.');
  // The row behind the window is already gone (the page re-rendered); the window must outlive it.
  await expect(page.getByText('No holdings')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  await page.goto('/help/trade-window');
  await expect(page.getByRole('heading', { name: 'The trade window, explained' })).toBeVisible();
  await expect(page.getByText('Break-even price', { exact: true })).toBeVisible();

  await page.goto('/dashboard');
  await expect(page.getByText('+₹1,902.89').first()).toBeVisible();
  await expect(page.getByText('₹157.11')).toBeVisible();
  await expect(page.getByText('7.6% of gross P&L')).toBeVisible();
  await expect(page.getByText('1 of 1 closed positions net positive')).toBeVisible();
  await expect(page.getByText('cash ₹5,01,902.89')).toBeVisible(); // opening cash + net P&L, exactly

  await page.goto('/orders');
  await expect(page.getByRole('row').filter({ hasText: 'SELL · CNC · MARKET' })).toBeVisible();
  await page.getByText('Charge breakdown & journal').first().click();
  await expect(page.getByText('Charges at the fill · profile v1').first()).toBeVisible();
  await expect(page.getByText('mistakes: early exit').first()).toBeVisible();
  await page.goto('/orders?status=REJECTED');
  await expect(page.getByText('Nothing matches')).toBeVisible();
});

test('export streams the CSV for this session; a profile edit becomes version 2', async ({ page }) => {
  await login(page);

  const res = await page.request.get('/api/export/trades');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('text/csv; charset=utf-8');
  const csv = await res.text();
  const lines = csv.split('\r\n').filter(Boolean);
  expect(lines).toHaveLength(3); // header + buy + sell
  expect(lines[0]).toMatch(/^﻿?trade_id,order_id,position_id/);
  expect(csv).toContain(',RELIANCE,NSE,INE002A01018,');
  expect(csv).toContain(',1258.15,62907.50,');
  expect(csv).toContain(',1299.35,64967.50,');

  await page.goto('/settings/charges');
  await expect(page.getByText('₹82.72 in charges with this profile')).toBeVisible();
  await page.locator('#cp-slippagePct').fill('0.1');
  await page.getByRole('button', { name: 'Save as new version' }).click();
  await expect(page.getByRole('status')).toContainText('Saved as version 2');
  await page.reload();
  await expect(page.getByText('Charge profile · v2')).toBeVisible();

  await page.goto('/settings');
  await expect(page.getByText('slippage 10 bps')).toBeVisible();
});
