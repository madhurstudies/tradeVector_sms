import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Sprint Week 1, Tuesday: "ESLint rule banning raw money arithmetic."
 *
 * The `Paise` brand stops a float being ASSIGNED to a money field; it cannot
 * stop `pricePaise * 1.18` being computed, rounded by hand, and cast back.
 * The rule in eslint.config.mjs closes that hole by naming convention —
 * every money identifier in this codebase ends in `Paise` — and by banning
 * the `as Paise` cast, which is the only way to smuggle an unrounded number
 * past `paise()`.
 *
 * This test runs the real config against snippets, so the rule cannot drift
 * into silence.
 */

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: process.cwd(), overrideConfigFile: 'eslint.config.mjs' });
});

const PRELUDE = `import { paise, type Paise } from '@/lib/money';\nconst pricePaise = paise(100); const qty = 3; const q = { ltpPaise: paise(5) };\n`;

async function moneyErrors(code: string, filePath = 'lib/example.ts'): Promise<string[]> {
  const [result] = await eslint.lintText(PRELUDE + code, { filePath });
  return (result?.messages ?? [])
    .filter((m) => m.ruleId === 'no-restricted-syntax')
    .map((m) => m.message);
}

describe('raw money arithmetic is a lint error', () => {
  it('flags `as Paise` — the cast that skips paise() validation', async () => {
    const errors = await moneyErrors('export const x = (pricePaise * 1.18) as Paise;');
    expect(errors.some((m) => m.includes('as Paise'))).toBe(true);
  });

  it('flags multiplying, dividing or modding a paise identifier', async () => {
    expect(await moneyErrors('export const a = pricePaise * 1.18;')).not.toHaveLength(0);
    expect(await moneyErrors('export const b = pricePaise / 100;')).not.toHaveLength(0);
    expect(await moneyErrors('export const c = pricePaise % 5;')).not.toHaveLength(0);
    expect(await moneyErrors('export const d = 2 * pricePaise;')).not.toHaveLength(0);
  });

  it('flags the same on a member expression', async () => {
    expect(await moneyErrors('export const e = q.ltpPaise * 1.02;')).not.toHaveLength(0);
    expect(await moneyErrors('export const f = q.ltpPaise / qty;')).not.toHaveLength(0);
  });

  it('flags Math.round/floor/ceil/trunc over a paise value', async () => {
    expect(await moneyErrors('export const g = Math.round(pricePaise * 1.18);')).not.toHaveLength(0);
    expect(await moneyErrors('export const h = Math.ceil(q.ltpPaise / 5);')).not.toHaveLength(0);
  });

  it('flags parseFloat / Number / toFixed on a paise value', async () => {
    expect(await moneyErrors('export const i = parseFloat(String(pricePaise));')).not.toHaveLength(0);
    expect(await moneyErrors('export const j = Number(q.ltpPaise);')).not.toHaveLength(0);
    expect(await moneyErrors('export const k = pricePaise.toFixed(2);')).not.toHaveLength(0);
  });

  it('allows the money helpers and integer comparison', async () => {
    expect(
      await moneyErrors(
        `import { add, bpsOf, formatPaise, times } from '@/lib/money';
         export const t = times(pricePaise, qty);
         export const g = bpsOf(t, 3);
         export const s = add(t, g);
         export const ok = s > pricePaise;
         export const text = formatPaise(s);`,
      ),
    ).toHaveLength(0);
  });

  it('does not fire on non-money identifiers', async () => {
    expect(await moneyErrors('export const pct = qty * 1.5; export const half = qty / 2;')).toHaveLength(0);
  });

  it('is off inside lib/money.ts and tests, where the arithmetic is the point', async () => {
    expect(await moneyErrors('export const a = pricePaise * 1.18;', 'lib/money.ts')).toHaveLength(0);
    expect(await moneyErrors('export const a = pricePaise * 1.18;', 'tests/unit/x.test.ts')).toHaveLength(0);
    expect(await moneyErrors('export const a = pricePaise * 1.18;', 'lib/charges/__tests__/x.test.ts')).toHaveLength(0);
  });
});
