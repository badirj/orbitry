'use client';

import { Info } from 'lucide-react';

/** A small "i" that explains a term in plain words, on hover or keyboard focus. */
export function InfoTip({ children, label = 'What is this?' }: { children: React.ReactNode; label?: string }) {
  return (
    <span className="infotip" tabIndex={0} aria-label={label}>
      <Info size={12} />
      <span className="infotip-body" role="tooltip">{children}</span>
    </span>
  );
}
