import { ImageResponse } from 'next/og';

export const alt = 'Orbitry: grow every app from one place';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The link preview card for the landing page and the rest of the site. */
export default function OpengraphImage() {
  const bars = [38, 52, 46, 64, 58, 76, 70, 88, 82, 100];
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: 'radial-gradient(circle at 85% 10%, #2a1f6e 0%, #0b0b10 55%)', color: '#f4f4f7', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div style={{ width: 52, height: 52, borderRadius: 26, background: 'linear-gradient(135deg, #8b7bff, #22d3ee)', boxShadow: '0 0 60px #6d5efc' }} />
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>Orbitry</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 700 }}>
            <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.04, letterSpacing: -3 }}>Grow every app</div>
            <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.04, letterSpacing: -3, color: '#a99cff' }}>from one place.</div>
            <div style={{ fontSize: 28, color: '#a1a1b5', marginTop: 26, lineHeight: 1.35 }}>Stores, ads, revenue and competitors in one dashboard, with an AI agent on guardrails.</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 260 }}>
            {bars.map((h, i) => (
              <div key={i} style={{ width: 22, height: `${h}%`, borderRadius: 6, background: i === bars.length - 1 ? '#34d399' : `rgba(139,123,255,${0.35 + i * 0.06})` }} />
            ))}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
