import { expect, test } from '@playwright/test';

/**
 * "Should not cause any error whatsoever": call once at the top of a spec and
 * every page error and console error in every test fails that test.
 */
const NOISE = [/Download the React DevTools/, /\[Fast Refresh\]/, /favicon/];

export function failOnBrowserErrors(): void {
  test.beforeEach(async ({ page }, info) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !NOISE.some((n) => n.test(m.text()))) problems.push(`console.error: ${m.text()}`);
    });
    (info as unknown as { problems: string[] }).problems = problems;
  });
  test.afterEach(async ({}, info) => {
    expect((info as unknown as { problems: string[] }).problems).toEqual([]);
  });
}
