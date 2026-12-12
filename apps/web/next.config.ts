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
    // Public API paths are also served at the root, so one domain can be ORBITRY_PUBLIC_URL:
    // webhook URLs, tracking links, the SDK, MCP and the app-link files then need no /api prefix.
    const passthrough = ['/webhooks/:path*', '/l/:path*', '/media/:path*', '/sdk/:path*', '/mcp', '/health', '/.well-known/:path*', '/auth/:path*', '/billing/stripe'];
    return [{ source: '/api/:path*', destination: `${api}/:path*` }, ...passthrough.map((source) => ({ source, destination: `${api}${source}` }))];
  },
};

export default config;
