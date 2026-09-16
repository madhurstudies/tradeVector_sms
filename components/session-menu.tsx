'use client';

import Link from 'next/link';

import { logoutAction } from '@/lib/auth/actions';

export function SessionMenu({ name, email }: { name: string; email: string }) {
  return (
    <div className="flex items-center gap-3">
      <Link href="/settings" className="hidden text-right sm:block" title="Settings">
        <p className="text-xs font-medium text-fg">{name}</p>
        <p className="text-[11px] text-muted">{email}</p>
      </Link>
      <Link href="/settings" aria-label="Settings" className="rounded-sm border border-line px-2.5 py-1 text-[11px] text-muted hover:text-fg sm:hidden">
        ⚙
      </Link>
      <form action={logoutAction}>
        <button
          type="submit"
          className="whitespace-nowrap rounded-sm border border-line px-2.5 py-1 text-[11px] text-muted transition-colors hover:text-fg"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
