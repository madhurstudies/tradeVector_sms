import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

/**
 * The non-negotiable rules from CLAUDE.md, enforced by the linter rather than
 * by remembering them.
 */
const NO_RAW_DATE = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message:
      'new Date() is banned outside lib/time/clock.ts. Inject a Clock and call clock.now().',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message:
      'Date.now() is banned outside lib/time/clock.ts. Inject a Clock and call clock.now().',
  },
];

/**
 * Raw money arithmetic (CLAUDE.md: all money is integer paise through
 * `lib/money.ts`). The `Paise` brand stops a float being ASSIGNED to a money
 * field; these selectors stop it being COMPUTED and cast back. They key on
 * the codebase convention that every money identifier ends in `Paise`.
 */
const MONEY = '[name=/[Pp]aise/]';
const MONEY_HELP = 'Use the helpers in lib/money.ts (times, bpsOf, pctOf, roundToUnit, divCeil, ratioBps, toRupeeNumber).';
const NO_RAW_MONEY = [
  {
    selector: "TSAsExpression > TSTypeReference[typeName.name='Paise']",
    message: '`as Paise` skips the integer check. Construct money with paise() or a lib/money.ts helper.',
  },
  {
    selector: "TSTypeAssertion > TSTypeReference[typeName.name='Paise']",
    message: '`<Paise>` skips the integer check. Construct money with paise() or a lib/money.ts helper.',
  },
  {
    selector: `BinaryExpression[operator=/^[*\\/%]$/] > Identifier${MONEY}`,
    message: `Raw arithmetic on a paise value produces a float. ${MONEY_HELP}`,
  },
  {
    selector: `BinaryExpression[operator=/^[*\\/%]$/] > MemberExpression[property.name=/[Pp]aise/]`,
    message: `Raw arithmetic on a paise value produces a float. ${MONEY_HELP}`,
  },
  {
    selector: `CallExpression[callee.object.name='Math'][callee.property.name=/^(round|floor|ceil|trunc)$/] Identifier${MONEY}`,
    message: `Rounding money by hand hides the rounding policy. ${MONEY_HELP}`,
  },
  {
    selector: `CallExpression[callee.name=/^(parseFloat|parseInt|Number)$/] Identifier${MONEY}`,
    message: 'Money never passes through parseFloat/Number. Read it with fromDb() or parseRupees().',
  },
  {
    selector: `CallExpression[callee.property.name=/^(toFixed|toPrecision)$/][callee.object.name=/[Pp]aise/], CallExpression[callee.property.name=/^(toFixed|toPrecision)$/][callee.object.property.name=/[Pp]aise/]`,
    message: 'Format money with formatPaise()/formatPaiseBare(), never toFixed.',
  },
];

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'drizzle/**', 'next-env.d.ts', 'tests/fixtures/**'] },

  ...nextCoreWebVitals,
  ...nextTypescript,

  {
    rules: {
      'no-restricted-syntax': ['error', ...NO_RAW_DATE, ...NO_RAW_MONEY],

      // TypeScript strict, no `any` (CLAUDE.md style rules).
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  {
    // The one file permitted to read the wall clock.
    files: ['lib/time/clock.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NO_RAW_MONEY] },
  },

  {
    // The one file permitted to do arithmetic on paise.
    files: ['lib/money.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NO_RAW_DATE] },
  },

  {
    // Tests construct fixed instants deliberately; that is the point of them.
    files: ['tests/**/*.ts', '**/__tests__/**/*.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
];

export default config;
