/**
 * Auth.js route handler. The one API route the app needs — an external caller
 * (the browser's auth flow) requires it, so it cannot be a Server Action.
 */

import { handlers } from '@/lib/auth';

export const runtime = 'nodejs'; // argon2 is a native module
export const { GET, POST } = handlers;
