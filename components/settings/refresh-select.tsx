'use client';

import { useLocalPref } from '@/components/ui/use-local-pref';
import { REFRESH_KEY, REFRESH_OPTIONS, refreshMs } from '@/lib/market/refresh';

/** Settings → Live prices. Read by `<AutoRefresh>` and the chart panel on their next tick. */
export function RefreshSelect() {
  const [pref, set] = useLocalPref(REFRESH_KEY, '');
  return (
    <select
      id="refresh-sec"
      value={String(refreshMs(pref) / 1000)}
      onChange={(e) => set(e.target.value)}
      className="h-8 rounded-sm border border-line bg-bg px-2 text-sm"
    >
      {REFRESH_OPTIONS.map((o) => (
        <option key={o.sec} value={o.sec}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
