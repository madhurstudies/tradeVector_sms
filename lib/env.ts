/**
 * Environment validation and hard guard rails (Appendix D §D.4).
 *
 * Imported at app boot. The app refuses to start rather than run in production
 * with a fake clock, a bypassed login, or a fixture data provider. Loud failure
 * beats silent compromise — the thing being protected is an irreplaceable
 * trading record.
 */

import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// `next dev` / `next build` load .env files themselves before any app code
// runs. Standalone scripts invoked through tsx (drizzle-kit, the seed script,
// the job scripts) have no such loader — so it happens here, in the one module
// every other module reads process.env through. Doing it in a script's own body
// would be too late: ESM evaluates imported modules (this one included) before
// the importing file's own statements run.
//
// `.env.local` first (personal overrides), `.env` as a fallback for anything
// not already set. Both are silent no-ops when the file is absent, which is
// exactly the Vercel case — there the real values are already in process.env.
// Skipped under test: the suite sets its own environment in tests/setup.ts and
// must not inherit whatever happens to be in a developer's .env.local, or the
// guard-rail tests below would pass in CI and fail on a machine that has one.
//
// Keyed on VITEST rather than NODE_ENV because those tests deliberately stub
// NODE_ENV to 'production' to prove the guards fire — VITEST is set on the
// process by the runner and cannot be shadowed that way.
if (!process.env.VITEST && process.env.NODE_ENV !== 'test') {
  loadDotenv({ path: '.env.local', quiet: true });
  loadDotenv({ path: '.env', quiet: true });
}

/** Overrides that must never be set in production. */
const DEV_ONLY_KEYS = ['TV_DEV_USER', 'TV_FIXED_TIME', 'TV_PROVIDER', 'TV_SCALE'] as const;

const isProduction = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

/**
 * An unset variable and one set to the empty string mean the same thing. Vercel
 * and `.env` files both produce `""` for a variable left blank, and a blank
 * AUTH_SECRET must fail the same way a missing one does.
 */
const optionalString = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  /**
   * Auth.js signing secret. Required in production; a fixed development value
   * is substituted locally so a fresh clone runs without setup.
   */
  AUTH_SECRET: optionalString(z.string().min(1)),

  /**
   * Registration policy in production (Charter §3, legal note: the app must
   * not be publicly signup-able while it serves exchange data). Unset →
   * registration is CLOSED. Set → a visitor must present this code to
   * register. Development and test are always open.
   */
  SIGNUP_INVITE_CODE: optionalString(z.string().min(8, 'SIGNUP_INVITE_CODE must be at least 8 characters')),

  // ── Dev-only seams ──
  /**
   * Email of a seed user to auto-log-in as. Never set in production.
   * Not validated as an email: the seed catalogue uses `@local` addresses,
   * which are deliberately unroutable and fail a standards-conformant check.
   */
  TV_DEV_USER: optionalString(z.string().min(3)),
  /** ISO instant the app should believe it is. Never set in production. */
  TV_FIXED_TIME: optionalString(z.string().datetime({ offset: true })),
  /** Quote source: 'yahoo' | 'fixture' | 'replay'. */
  TV_PROVIDER: optionalString(z.enum(['yahoo', 'fixture', 'replay'])),
  /** Speed multiplier for ScaledClock. */
  TV_SCALE: optionalString(z.coerce.number().positive()),
});

function loadEnv() {
  // ── Guard rail 1: no dev override may reach production ──
  if (isProduction) {
    for (const key of DEV_ONLY_KEYS) {
      if (process.env[key]) {
        throw new Error(
          `FATAL: ${key} is set in production. Refusing to start. ` +
            `Dev seams must never run against the real trading record.`,
        );
      }
    }
  }

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`FATAL: invalid environment.\n${issues}`);
  }

  const env = parsed.data;

  // ── Guard rail 2: production needs a real secret ──
  if (isProduction && !env.AUTH_SECRET) {
    throw new Error('FATAL: AUTH_SECRET is required in production.');
  }

  return {
    ...env,
    AUTH_SECRET: env.AUTH_SECRET ?? 'dev-only-insecure-secret-do-not-use-in-production',
    isProduction,
    isTest,
    isDevelopment: !isProduction && !isTest,
  };
}

export const env = loadEnv();

export type SignupPolicy = 'open' | 'invite' | 'closed';

/**
 * Who may create an account. Personal, single-user tool: production is closed
 * by default, and opens only to holders of an invite code you set yourself.
 */
export function signupPolicy(): SignupPolicy {
  if (!env.isProduction) return 'open';
  return env.SIGNUP_INVITE_CODE ? 'invite' : 'closed';
}
