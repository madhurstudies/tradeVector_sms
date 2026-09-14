import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Native module: argon2 must not be bundled into the server chunk.
  serverExternalPackages: ['@node-rs/argon2'],
  typedRoutes: false,
};

export default nextConfig;
