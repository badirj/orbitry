'use client';

import { FileUp, FlaskConical, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

/**
 * Brand marks for connectors and agent clients. Logos are Simple Icons (CC0) in /public/logos,
 * drawn white (or `fg`) on the brand color. Brands Simple Icons does not carry get a monogram tile.
 */
const BRANDS: Record<string, { logo?: string; color: string; mono?: string; icon?: LucideIcon; fg?: string }> = {
  'google-ads': { logo: 'googleads', color: '#4285F4' },
  'meta-ads': { logo: 'meta', color: '#0467DF' },
  'meta-ad-library': { logo: 'meta', color: '#0467DF' },
  'tiktok-ads': { logo: 'tiktok', color: '#111111' },
  'tiktok-content': { logo: 'tiktok', color: '#111111' },
  'tiktok-ad-library': { logo: 'tiktok', color: '#111111' },
  'apple-ads': { logo: 'apple', color: '#1d1d1f' },
  'app-store-connect': { logo: 'appstore', color: '#0D96F6' },
  'google-play': { logo: 'googleplay', color: '#01875F' },
  revenuecat: { logo: 'revenuecat', color: '#F2545B' },
  posthog: { logo: 'posthog', color: '#1D4AFF' },
  ga4: { logo: 'googleanalytics', color: '#E37400' },
  instagram: { logo: 'instagram', color: '#FF0069' },
  youtube: { logo: 'youtube', color: '#FF0000' },
  appsflyer: { color: '#1BC47D', mono: 'AF' },
  adjust: { color: '#00BED5', mono: 'Ad' },
  amplitude: { color: '#1E61F0', mono: 'A' },
  postiz: { logo: 'postiz', color: '#612BD3' },
  sandbox: { color: '#6d5cf0', icon: FlaskConical },
  'applovin-max': { color: '#0B5CFF', mono: 'AL' },
  'applovin-ads': { color: '#0B5CFF', mono: 'AL' },
  admob: { logo: 'googleadmob', color: '#EA4335' },
  'unity-ads': { logo: 'unity', color: '#111111' },
  'snapchat-ads': { logo: 'snapchat', color: '#FFFC00', fg: '#111111' },
  adapty: { color: '#6720FF', mono: 'Ay' },
  mixpanel: { logo: 'mixpanel', color: '#7856FF' },
  stripe: { logo: 'stripe', color: '#635BFF' },
  hardal: { color: '#E8B10C', mono: 'H', fg: '#1a1406' },
  custom: { color: '#334155', icon: FileUp },
  claude: { logo: 'claude', color: '#D97757' },
  cursor: { logo: 'cursor', color: '#111111' },
};

export function BrandLogo({ id, size = 36 }: { id: string; size?: number }) {
  const b = BRANDS[id] ?? { color: '#3f3f46', mono: id.slice(0, 1).toUpperCase() };
  return (
    <span className="brand-logo" style={{ width: size, height: size, background: b.color, borderRadius: size * 0.26 }} aria-hidden>
      {b.logo ? (
        <span
          className="brand-glyph"
          style={{ WebkitMaskImage: `url(/logos/${b.logo}.svg)`, maskImage: `url(/logos/${b.logo}.svg)`, width: size * 0.52, height: size * 0.52, background: b.fg }}
        />
      ) : b.icon ? (
        <b.icon size={size * 0.5} color="white" strokeWidth={2} />
      ) : (
        <span style={{ fontSize: size * 0.38, fontWeight: 700, color: b.fg ?? 'white', letterSpacing: '-0.02em' }}>{b.mono}</span>
      )}
    </span>
  );
}

/** An app's store icon, or a gradient tile with its first letter. */
export function AppIcon({ src, name, size = 32 }: { src?: string | null; name: string; size?: number }) {
  // Store CDNs sometimes drop a request when many icons load at once: retry once, then show the monogram.
  const [tries, setTries] = useState(0);
  if (src && tries < 2)
    return (
      <img
        key={tries}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        className="app-icon"
        style={{ width: size, height: size, borderRadius: size * 0.24 }}
        onError={() => setTimeout(() => setTries((t) => t + 1), tries ? 0 : 700)}
      />
    );
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span
      className="app-icon placeholder"
      style={{ width: size, height: size, borderRadius: size * 0.24, fontSize: size * 0.44, background: `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 50) % 360} 70% 45%))` }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
