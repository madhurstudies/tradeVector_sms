import Link from 'next/link';

/**
 * The footer disclaimer Charter §3 asks for. Rendered on every page — auth
 * and app layouts alike — so no screen can be screenshotted without it.
 * Wording is deliberately plain: what this is, what it is not, whose data.
 */
export function Disclaimer({ className = '' }: { className?: string }) {
  return (
    <footer className={`border-t border-line px-4 py-3 text-center text-[11px] leading-relaxed text-muted ${className}`}>
      Paper trading only — no real money, no real orders. A personal, non-commercial tool for
      measuring one&apos;s own decisions; not investment advice. Not affiliated with Zerodha, NSE
      or BSE; charge rates are their published figures. Market data is delayed ~15 minutes and is
      never shown as live.{' '}
      <Link href="/changelog" className="underline decoration-line underline-offset-2 hover:text-fg">
        What&apos;s new
      </Link>
    </footer>
  );
}
