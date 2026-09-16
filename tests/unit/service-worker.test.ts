import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';

/**
 * The worker is plain JS outside the TypeScript build. This at least proves
 * it parses, and that its routing rules say what the comment says they say.
 */
const src = readFileSync('public/sw.js', 'utf8');

describe('public/sw.js', () => {
  it('parses as a script', () => {
    expect(() => new Script(src, { filename: 'sw.js' })).not.toThrow();
  });

  it('never caches the API, the dev tools or non-GET requests, and falls back to /offline', () => {
    expect(src).toContain("url.pathname.startsWith('/api/')");
    expect(src).toContain("url.pathname.startsWith('/dev')");
    expect(src).toContain("if (request.method !== 'GET') return;");
    expect(src).toContain("const OFFLINE_URL = '/offline';");
    expect(src).toContain("request.mode === 'navigate'");
  });

  it('cache-firsts only hashed static assets and icons', () => {
    expect(src).toContain("url.pathname.startsWith('/_next/static/')");
    expect(src).toContain("url.pathname.startsWith('/icons/')");
  });
});
