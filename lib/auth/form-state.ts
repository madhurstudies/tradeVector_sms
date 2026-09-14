/**
 * Form state shared between the auth server actions and the client forms.
 *
 * Lives outside `actions.ts` because a `'use server'` module may only export
 * async functions — a plain object export there is a build error.
 */

export interface FormState {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** Echoed back so a failed submit does not clear what was typed. */
  values?: Record<string, string>;
}

export const EMPTY_FORM_STATE: FormState = { ok: false };
