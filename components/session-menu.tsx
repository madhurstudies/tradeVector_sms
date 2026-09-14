'use client';

import { logoutAction } from '@/lib/auth/actions';

export function SessionMenu({ name, email }: { name: string; email: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right sm:block">
        <p className="text-xs font-medium text-fg">{name}</p>
        <p className="text-[11px] text-muted">{email}</p>
      </div>
      <form action={logoutAction}>
        <button
          type="submit"
          className="rounded-sm border border-line px-2.5 py-1 text-[11px] text-muted transition-colors hover:text-fg"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
