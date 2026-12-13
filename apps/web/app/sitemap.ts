import type { MetadataRoute } from 'next';

const SITE = process.env.ORBITRY_APP_URL || 'https://app.orbitry.co';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE}/site`, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/pricing`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE}/changelog`, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${SITE}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE}/terms`, changeFrequency: 'yearly', priority: 0.2 },
  ];
}
