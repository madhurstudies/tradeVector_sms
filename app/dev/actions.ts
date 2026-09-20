'use server';

/**
 * Server Actions for the /dev page — thin wrappers over `lib/dev/commands.ts`.
 *
 * Every mutation ends with `revalidatePath('/', 'layout')`: the client Router
 * Cache serves cached layouts on <Link> navigation, and the app layout renders
 * the current user's name and the clock. Without the root revalidation, the
 * dashboard would show the previous user after a switch. Then `redirect()`,
 * which throws by design and therefore sits outside the try/catch.
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import * as cmd from '@/lib/dev/commands';
import { assertDevTools } from '@/lib/dev/guards';
import { getDevState } from '@/lib/dev/state';

type Outcome = { to: string } | { error: string };

function devUrl(params: Record<string, string>): string {
  const q = new URLSearchParams(params).toString();
  return q ? `/dev?${q}` : '/dev';
}

async function run(fn: () => Promise<Outcome | void> | Outcome | void): Promise<never> {
  assertDevTools();
  let outcome: Outcome = { to: '/dev' };
  try {
    const r = await fn();
    if (r) outcome = r;
  } catch (error) {
    outcome = { error: error instanceof Error ? error.message : String(error) };
  }
  revalidatePath('/', 'layout');
  redirect('error' in outcome ? devUrl({ error: outcome.error }) : outcome.to);
}

const field = (fd: FormData, name: string): string => String(fd.get(name) ?? '').trim();

export async function applyScenarioAction(formData: FormData): Promise<never> {
  const id = field(formData, 'id');
  return run(async () => {
    const r = await cmd.applyScenario(id);
    return { to: r.route };
  });
}

export async function setClockAction(formData: FormData): Promise<never> {
  const time = field(formData, 'time');
  return run(() => {
    if (time === 'system') cmd.useSystemClock();
    else cmd.setClock(time);
  });
}

export async function advanceClockAction(formData: FormData): Promise<never> {
  const minutes = Number(field(formData, 'minutes'));
  return run(() => {
    if (field(formData, 'minutes') === 'next-day') cmd.nextTradingDay();
    else cmd.advanceClock(minutes);
  });
}

export async function setUserAction(formData: FormData): Promise<never> {
  const email = field(formData, 'email');
  return run(async () => {
    await cmd.setUser(email === '' || email === 'none' ? null : email);
  });
}

export async function setProviderAction(formData: FormData): Promise<never> {
  const provider = field(formData, 'provider');
  return run(() => {
    cmd.setProvider(provider);
  });
}

export async function setPriceAction(formData: FormData): Promise<never> {
  const symbol = field(formData, 'symbol');
  const bps = field(formData, 'bps');
  const rupees = field(formData, 'rupees');
  return run(() => {
    if (bps) cmd.movePrice(symbol, Number(bps));
    else {
      const value = Number(rupees.replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(value)) throw new Error(`Not a price: ${rupees}`);
      cmd.setPrice(symbol, Math.round(value * 100));
    }
  });
}

export async function depositAction(formData: FormData): Promise<never> {
  const rupees = Number(field(formData, 'rupees'));
  return run(async () => {
    const email = getDevState().user;
    if (!email) throw new Error('Pick a dev user first.');
    await cmd.depositFunds(email, rupees);
  });
}

export async function resetDbAction(): Promise<never> {
  return run(async () => {
    await cmd.resetDatabase();
    return { to: devUrl({ notice: 'Database reset and reseeded.' }) };
  });
}

export async function clearStateAction(): Promise<never> {
  return run(() => {
    cmd.clearAll();
    return { to: devUrl({ notice: 'Dev state cleared — back to env defaults.' }) };
  });
}

/** Stops / targets / resting limits / square-off / corporate actions, now, for everyone — what the jobs do. */
export async function automateAction(): Promise<never> {
  return run(async () => {
    const r = await cmd.automate();
    return {
      to: devUrl({
        notice: `Automation: limits ${r.limitsFilled} filled / ${r.limitsRejected} rejected · stops ${r.stopsHit} · targets ${r.targetsHit} · squared off ${r.squaredOff} · corporate ${r.corporateApplied} applied · waiting ${r.waiting}`,
      }),
    };
  });
}
