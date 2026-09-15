'use client';

import type { ComponentProps } from 'react';

/** A form that asks before submitting. The one piece of client JS on /dev. */
export function ConfirmForm({
  message,
  ...props
}: ComponentProps<'form'> & { message: string }) {
  return (
    <form
      {...props}
      onSubmit={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    />
  );
}
