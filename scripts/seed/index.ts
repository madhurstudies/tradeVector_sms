/**
 * `npm run db:seed` — CLI wrapper over `lib/db/seed.ts`.
 *
 * The seed logic lives in the library so the dev tools' "reset" action and
 * this command are the same code. This file only adds the console output and
 * process exit codes.
 */

// .env files are loaded by lib/env.ts, which every import path here reaches.

import { closeDb } from '@/lib/db';
import { seedDatabase } from '@/lib/db/seed';
import { SEED_PASSWORD } from '@/lib/db/seed-data';
import { assertNotProductionDb } from '@/lib/dev/guards';

async function main(): Promise<void> {
  await assertNotProductionDb();

  console.log('Wiping existing seed data and reseeding…');
  const report = await seedDatabase();

  console.log(`Seeded ${report.holidays} NSE holidays for 2026`);
  console.log(`Seeded ${report.instruments} instruments`);
  console.log('Seeded users:');
  for (const u of report.users) {
    console.log(`  ✓ ${u.email.padEnd(20)} ${u.note}`);
  }

  console.log(`\nAll seed users share the password: ${SEED_PASSWORD}`);
  console.log('Auto-login with:  TV_DEV_USER=dev-trader@local npm run dev');
  console.log('Or open the dev tools at http://localhost:3000/dev');
}

main()
  .then(() => closeDb())
  .then(() => process.exit(0))
  .catch(async (error) => {
    console.error('\nSeed failed:', error instanceof Error ? error.message : error);
    await closeDb().catch(() => {});
    process.exit(1);
  });
