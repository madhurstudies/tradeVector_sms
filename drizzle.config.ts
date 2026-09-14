import { config as loadEnv } from 'dotenv';

// Plain `dotenv/config` only reads `.env`, not `.env.local` — that fallback is
// a Next.js-only convention. Standalone scripts (this one included) need it
// spelled out: `.env.local` first (personal overrides), `.env` as a fallback
// for anything not already set.
loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });
import { defineConfig } from 'drizzle-kit';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required to run migrations.');
}

export default defineConfig({
  schema: './lib/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL },
  verbose: true,
  strict: true,
});
