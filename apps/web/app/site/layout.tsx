import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: "Orbitry: grow every app from one place",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
