import type { NextConfig } from 'next';

const api = process.env.ORBITRY_API_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  // The dashboard talks to the API through /api so the session cookie stays first-party.
  poweredByHeader: false,
  // The dev badge would sit on the app switcher.
  devIndicators: { position: 'bottom-right' },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/:path*` }];
  },
};

export default config;
