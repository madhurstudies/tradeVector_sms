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

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'drizzle/**', 'next-env.d.ts'] },

  ...nextCoreWebVitals,
  ...nextTypescript,

  {
    rules: {
      'no-restricted-syntax': ['error', ...NO_RAW_DATE],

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
    rules: { 'no-restricted-syntax': 'off' },
  },

  {
    // Tests construct fixed instants deliberately; that is the point of them.
    files: ['tests/**/*.ts', '**/__tests__/**/*.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
];

export default config;
