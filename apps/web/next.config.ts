import type { NextConfig } from 'next';

const api = process.env.ORBITRY_API_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  // The dashboard talks to the API through /api so the session cookie stays first-party.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/:path*` }];
  },
};

export default config;
