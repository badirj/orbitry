import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import './globals.css';

const SITE = process.env.ORBITRY_APP_URL || 'https://app.orbitry.co';
const DESCRIPTION =
  'Revenue, installs, ad spend and competitors for every app you ship, in one dashboard. Orbitry tells you what changed and lets your AI agent act on it, with guardrails.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'Orbitry', template: '%s · Orbitry' },
  description: DESCRIPTION,
  applicationName: 'Orbitry',
  openGraph: { type: 'website', siteName: 'Orbitry', title: 'Orbitry: grow every app from one place', description: DESCRIPTION, url: '/site' },
  twitter: { card: 'summary_large_image', title: 'Orbitry: grow every app from one place', description: DESCRIPTION },
};

export const viewport: Viewport = { themeColor: '#0b0b10', colorScheme: 'dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
