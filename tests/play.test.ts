import { parsePlayPage, playPackageOf } from '@orbitry/core';
import { describe, expect, it } from 'vitest';

const page = (ld: object) => `<html><head><script type="application/ld+json" nonce="x">${JSON.stringify(ld)}</script></head></html>`;

describe('Google Play lookup', () => {
  it('tells a package name or store link from a search term', () => {
    expect(playPackageOf('com.duolingo')).toBe('com.duolingo');
    expect(playPackageOf(' org.isoron.uhabits ')).toBe('org.isoron.uhabits');
    expect(playPackageOf('https://play.google.com/store/apps/details?id=com.habitnow&hl=tr')).toBe('com.habitnow');
    expect(playPackageOf('habit tracker')).toBeNull();
    expect(playPackageOf('duolingo')).toBeNull();
    expect(playPackageOf('1.5')).toBeNull();
  });

  it('reads name, icon, developer, category and rating from the store page', () => {
    const app = parsePlayPage(
      page({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Duolingo: Learn Languages',
        applicationCategory: 'EDUCATION',
        image: 'https://play-lh.googleusercontent.com/abc',
        author: { '@type': 'Person', name: 'Duolingo' },
        aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.751232624053955', ratingCount: '52669943' },
      }),
      'com.duolingo',
    );
    expect(app).toEqual({
      androidPackage: 'com.duolingo',
      name: 'Duolingo: Learn Languages',
      sellerName: 'Duolingo',
      iconUrl: 'https://play-lh.googleusercontent.com/abc=s256',
      storeUrl: 'https://play.google.com/store/apps/details?id=com.duolingo',
      category: 'Education',
      rating: 4.8,
      ratingCount: 52669943,
    });
  });

  it('returns null when the page has no app data', () => {
    expect(parsePlayPage('<html>not found</html>', 'com.x')).toBeNull();
    expect(parsePlayPage(page({ '@type': 'Organization', name: 'Google' }), 'com.x')).toBeNull();
  });
});
