import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: "Pricing",
  description: "Start free with one app. Pro and Studio plans for more apps, every data source and your team. Or host Orbitry yourself for free.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
