'use client';

import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';

const OPTIONS = ['light', 'dark', 'system'] as const;

const NO_SUBSCRIBE = () => () => {};

/**
 * True only after hydration. The server cannot know which theme is stored in
 * the browser, so the toggle renders as a blank placeholder until the client
 * takes over — otherwise the active state flickers on first paint.
 */
function useHydrated(): boolean {
  return useSyncExternalStore(
    NO_SUBSCRIBE,
    () => true, // client
    () => false, // server and the hydration pass
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();

  if (!hydrated) return <div className="h-7 w-[104px]" aria-hidden />;

  return (
    <div
      className="flex items-center rounded-sm border border-line p-0.5"
      role="group"
      aria-label="Theme"
    >
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setTheme(option)}
          aria-pressed={theme === option}
          className={`rounded-[2px] px-2 py-1 text-[11px] capitalize transition-colors ${
            theme === option ? 'bg-bg-inset text-fg' : 'text-muted hover:text-fg'
          }`}
        >
          {option}
        </button>
      ))}
    </div>
  );
}
