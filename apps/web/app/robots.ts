import type { MetadataRoute } from 'next';

const SITE = process.env.ORBITRY_APP_URL || 'https://app.orbitry.co';

/** Search engines may read the public pages; the dashboard stays out of results. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: ['/_next/', '/site', '/pricing', '/privacy', '/terms', '/changelog'], disallow: '/' },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
