import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Native module: argon2 must not be bundled into the server chunk.
  serverExternalPackages: ['@node-rs/argon2'],
  typedRoutes: false,

  // lib/dev/state.ts reads a file at a runtime-determined path. Next's file
  // tracer cannot see which, so it conservatively includes the whole project
  // in every function bundle — docs, tests, the chat log. None of that belongs
  // in a deployed artifact. Everything a function can actually need is under
  // app/, lib/, components/, public/ and node_modules/, which tracing finds on
  // its own through imports.
  outputFileTracingExcludes: {
    '/*': [
      './docs/**/*',
      './tests/**/*',
      './chat/**/*',
      './scripts/**/*',
      './drizzle/**/*',
      './.claude/**/*',
      './.github/**/*',
      './*.md',
    ],
  },
};

export default nextConfig;
