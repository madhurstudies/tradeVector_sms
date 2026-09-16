import type { Metadata } from 'next';
import Link from 'next/link';

import { ChargeProfileForm } from '@/components/settings/charge-profile-form';
import { Button, Card } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { roundTrip } from '@/lib/charges/engine';
import { getActiveProfile, ratesFromProfile } from '@/lib/charges/profile';
import { inputValuesFromRates } from '@/lib/charges/profile-input';
import { REFERENCE_ENTRY, REFERENCE_EXIT } from '@/lib/charges/reference-round-trip';
import { formatPaise } from '@/lib/money';
import { resetChargeProfileAction, saveChargeProfileAction } from './actions';

export const metadata: Metadata = { title: 'Charge profile' };

export default async function Page() {
  const user = await requireUser();
  const profile = await getActiveProfile(user.id);
  const rates = ratesFromProfile(profile);
  const mine = roundTrip(REFERENCE_ENTRY, REFERENCE_EXIT, rates);
  const zerodha = roundTrip(REFERENCE_ENTRY, REFERENCE_EXIT, ZERODHA_DEFAULTS);
  const differs = mine.totalChargesPaise !== zerodha.totalChargesPaise;

  return (
    <div className="flex flex-col gap-4">
      <Card
        title={`Charge profile · v${profile.version} · ${profile.name}`}
        action={
          <form action={resetChargeProfileAction}>
            <Button type="submit" variant="ghost" className="h-8 px-3 text-xs">Reset to Zerodha defaults</Button>
          </form>
        }
      >
        <p className="mb-4 text-xs text-muted">
          Reference round trip — 100 shares at ₹1,000 bought and sold at ₹1,010, intraday, NSE: <span className="tnum font-medium text-fg">{formatPaise(mine.totalChargesPaise)}</span> in charges with this profile
          {differs ? <> vs <span className="tnum">{formatPaise(zerodha.totalChargesPaise)}</span> with Zerodha&apos;s published rates</> : <> — equal to Zerodha&apos;s calculator to the paisa</>}.
          Net on ₹1,000 gross: <span className="tnum font-medium text-fg">{formatPaise(mine.netPnlPaise)}</span>.
        </p>
        <ChargeProfileForm action={saveChargeProfileAction} initial={inputValuesFromRates(rates, profile.name)} version={profile.version} />
        <p className="mt-4 border-t border-line pt-3 text-[11px] text-muted">
          Rates are typed as the percentages the broker publishes and stored as basis points. They never update themselves — a weekly job compares Zerodha&apos;s page to the defaults and alerts on drift (<Link href="/settings" className="underline">Settings</Link>).
        </p>
      </Card>
    </div>
  );
}
