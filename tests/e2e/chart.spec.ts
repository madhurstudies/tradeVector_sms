import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { failOnBrowserErrors } from './no-errors';

/**
 * The chart, in a real browser: the Chart tab, timeframes and styles, your
 * fills as markers, B from the chart header, the dashboard split with its
 * drag handle, the floating button, and the icons on watchlist rows, search
 * hits and position rows. As holdings@local (two seeded fills, one RELIANCE).
 */

async function dev(request: APIRequestContext, body: Record<string, unknown>) {
  const res = await request.post('/dev/api', { data: body });
  expect(res.ok(), `dev api ${JSON.stringify(body)} → ${res.status()}`).toBe(true);
  return res.json();
}

const chart = (page: Page) => page.getByTestId('price-chart');

async function expectDrawn(page: Page, minBars = 10) {
  await expect(chart(page)).toHaveAttribute('data-ready', '1');
  await expect.poll(async () => Number(await chart(page).getAttribute('data-bars'))).toBeGreaterThanOrEqual(minBars);
  const canvas = chart(page).locator('canvas').first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(200);
  expect(box!.height).toBeGreaterThan(100);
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

test('the Chart tab draws the first watchlist scrip with every timeframe and style, and the seeded fill as a marker', async ({ page }) => {
  await page.goto('/dashboard');
  await page.getByRole('navigation', { name: 'Primary' }).first().getByRole('link', { name: 'Chart' }).click();
  await expect(page).toHaveURL(/\/chart/);
  const panel = page.getByTestId('chart-panel');
  await expect(panel).toContainText('RELIANCE');
  await expect(panel).toContainText('₹1,257.50');
  await expect(panel).toContainText('DELAYED');
  await expectDrawn(page);
  await expect(chart(page)).toHaveAttribute('data-timeframe', '1D');
  await expect(chart(page)).toHaveAttribute('data-markers', '1'); // the seeded 50-share buy on 15 Sep

  for (const tf of ['5m', '15m', '1h', '1W', '1M']) {
    await panel.getByRole('tab', { name: tf, exact: true }).click();
    await expect(chart(page)).toHaveAttribute('data-timeframe', tf);
    await expectDrawn(page);
    await expect(chart(page), tf).toHaveAttribute('data-markers', '1'); // the same fill, on every timeframe
  }
  await panel.getByRole('tab', { name: '1m', exact: true }).click();
  await expect(chart(page)).toHaveAttribute('data-timeframe', '1m');
  await expectDrawn(page);
  await expect(chart(page)).toHaveAttribute('data-markers', '0'); // yesterday's fill is off a one-day chart
  await expect(panel).toContainText(/\d+ bars · 0 of your fills/);

  await panel.getByRole('tab', { name: '1D', exact: true }).click();
  for (const style of ['Bars', 'Line', 'Area', 'Candles']) {
    await panel.getByRole('tab', { name: style, exact: true }).click();
    await expect(chart(page)).toHaveAttribute('data-style', style.toLowerCase());
    await expectDrawn(page);
    await expect(chart(page)).toHaveAttribute('data-markers', '1');
  }
  await expect(page.getByTestId('chart-legend')).toContainText(/O 1,[\d.,]+H 1,[\d.,]+L 1,[\d.,]+C 1,257\.50/);
  await expect(panel.getByRole('link', { name: 'TradingView', exact: true })).toHaveAttribute('href', 'https://www.tradingview.com/');
  await expect(panel.getByRole('link', { name: 'Charting by TradingView' })).toBeVisible(); // the library's own attribution logo
});

test('B in the chart header opens the same trade window; the fill appears as a second marker', async ({ page }) => {
  await page.goto('/chart?tf=1D');
  await expectDrawn(page);
  await page.getByTestId('chart-panel').getByRole('button', { name: 'BUY RELIANCE' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('₹1,258.15').first()).toBeVisible();
  await dialog.locator('#tw-qty').fill('10');
  await dialog.locator('#tw-thesis').fill('Adding from the chart after the pullback held');
  await dialog.getByRole('button', { name: 'BUY', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Bought 10 RELIANCE @ ₹1,258.15');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expectDrawn(page);
  await expect(chart(page)).toHaveAttribute('data-markers', '2');
  await expect(page.getByTestId('chart-panel')).toContainText('2 of your fills');
});

test('search on the Chart page switches scrip; ?instrument= picks one directly', async ({ page }) => {
  await page.goto('/chart');
  await page.getByLabel('Search instruments for the chart').fill('tcs');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('list', { name: 'Search results' }).getByRole('link', { name: /TCS/ }).first().click();
  await expect(page.getByTestId('chart-panel')).toContainText('TCS');
  await expectDrawn(page);
  await expect(chart(page)).toHaveAttribute('data-markers', '1'); // the seeded 10-share TCS buy
  await expect(page.getByRole('link', { name: 'RELIANCE', exact: true })).toBeVisible(); // watchlist chips
});

test('the dashboard splits: the chart button opens the right pane, the handle drags, the split is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/dashboard');
  const pane = page.getByTestId('split-pane');
  await expect(pane).toHaveAttribute('data-open', '0');
  await expect(page.getByTestId('split-right')).toHaveCount(0);

  await page.getByTestId('split-toggle').click();
  await expect(pane).toHaveAttribute('data-open', '1');
  await expect(page.getByTestId('split-right')).toBeVisible();
  await expectDrawn(page);
  await expect(page.getByTestId('chart-panel')).toContainText('RELIANCE');
  await expect(page.getByText('The five numbers')).toBeVisible(); // the dashboard is still there on the left

  const handle = page.getByTestId('split-handle');
  const before = Number(await pane.getAttribute('data-ratio'));
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x - 250, box.y + 100, { steps: 8 });
  await page.mouse.up();
  const after = Number(await pane.getAttribute('data-ratio'));
  expect(after).toBeLessThan(before);
  expect(after).toBeGreaterThanOrEqual(0.3);

  await handle.focus();
  await page.keyboard.press('ArrowRight');
  expect(Number(await pane.getAttribute('data-ratio'))).toBeCloseTo(after + 0.05, 2);

  await page.reload();
  await expect(pane).toHaveAttribute('data-open', '1'); // remembered
  await expect(page.getByTestId('split-right')).toBeVisible();
  await page.getByTestId('split-toggle').click();
  await expect(pane).toHaveAttribute('data-open', '0');
});

test('the floating button, the watchlist icon, the search-hit icon and the position-row icon all lead to the chart', async ({ page }) => {
  await page.goto('/watchlist');
  await expect(page.getByTestId('chart-fab')).toBeVisible();
  await page.getByRole('listitem').filter({ hasText: 'RELIANCE' }).getByRole('link', { name: 'Chart RELIANCE' }).click();
  await expect(page).toHaveURL(/\/chart\?instrument=\d+/);
  await expect(page.getByTestId('chart-panel')).toContainText('RELIANCE');
  await expect(page.getByTestId('chart-fab')).toHaveCount(0); // not on the chart page itself

  await page.goto('/watchlist');
  await page.getByLabel('Search instruments').fill('infy');
  await expect(page.getByRole('link', { name: 'Chart INFY' }).first()).toHaveAttribute('href', /\/chart\?instrument=\d+/);

  await page.goto('/holdings');
  await page.getByRole('row').filter({ hasText: 'TCS' }).getByRole('link', { name: 'Chart TCS' }).click();
  await expect(page.getByTestId('chart-panel')).toContainText('TCS');

  await page.goto('/funds');
  await page.getByTestId('chart-fab').click();
  await expect(page).toHaveURL(/\/chart/);
});

test('fits a phone: no horizontal scroll, the chart still draws, the pane stacks', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto('/chart');
  await expectDrawn(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
  await page.goto('/dashboard');
  await page.getByTestId('split-toggle').click();
  await expect(page.getByTestId('split-right')).toBeVisible();
  await expect(page.getByTestId('split-handle')).toBeHidden(); // no drag handle when stacked
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
});
