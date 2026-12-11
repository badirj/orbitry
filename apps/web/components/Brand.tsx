'use client';

import { useId } from 'react';

/**
 * The Orbitry mark: a planet with a tilted orbit passing in front of it and a satellite on the
 * near side. The back of the orbit is drawn first and dimmed so the ring reads as 3D.
 */
export function OrbitryMark({ size = 28, animated = false }: { size?: number; animated?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className={`orbitry-mark ${animated ? 'animated' : ''}`}>
      <defs>
        <radialGradient id={`${id}p`} cx="0.34" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#d9d3ff" />
          <stop offset="0.38" stopColor="#8b7bff" />
          <stop offset="1" stopColor="#3a2aa8" />
        </radialGradient>
        <linearGradient id={`${id}r`} x1="2" y1="16" x2="30" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="0.55" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#f0abfc" />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.4" stopColor="#a5f3fc" stopOpacity="0.9" />
          <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="rotate(-24 16 16)">
        <path d="M2 16 A14 5.4 0 0 1 30 16" stroke={`url(#${id}r)`} strokeOpacity="0.4" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="16" cy="16" r="8.4" fill={`url(#${id}p)`} />
        <path d="M9.4 13.6 A7 7 0 0 1 18.4 9.4" stroke="white" strokeOpacity="0.28" strokeWidth="1" strokeLinecap="round" />
        <path d="M2 16 A14 5.4 0 0 0 30 16" stroke={`url(#${id}r)`} strokeWidth="2.1" strokeLinecap="round" />
        <g className="sat">
          <circle cx="26.7" cy="19.5" r="4" fill={`url(#${id}g)`} />
          <circle cx="26.7" cy="19.5" r="2" fill="white" />
        </g>
      </g>
    </svg>
  );
}

export function OrbitryLogo({ size = 26, text = true }: { size?: number; text?: boolean }) {
  return (
    <span className="orbitry-logo">
      <OrbitryMark size={size} />
      {text && <span className="orbitry-word" style={{ fontSize: size * 0.62 }}>Orbitry</span>}
    </span>
  );
}
