import { AbsoluteFill, Sequence, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { ReviewQuoteProps } from '../templates';
import { Outro } from './AppPromo';

const font = 'Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function Quote({ p }: { p: ReviewQuoteProps }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', flexDirection: 'column', gap: width * 0.05, padding: width * 0.09 }}>
      <div style={{ display: 'flex', gap: width * 0.015 }}>
        {Array.from({ length: 5 }, (_, i) => {
          const s = spring({ frame: frame - i * 4, fps, config: { damping: 10 } });
          return (
            <svg key={i} viewBox="0 0 24 24" width={width * 0.08} height={width * 0.08} style={{ transform: `scale(${s})` }} fill={i < p.rating ? '#FBBF24' : '#475569'}>
              <path d="M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95L12 2.5z" />
            </svg>
          );
        })}
      </div>
      <div
        style={{
          color: p.colors.text,
          fontFamily: font,
          fontWeight: 700,
          fontSize: width * (p.quote.length > 120 ? 0.048 : 0.06),
          lineHeight: 1.25,
          textAlign: 'center',
          opacity: spring({ frame: frame - 15, fps }),
        }}
      >
        “{p.quote}”
      </div>
      <div style={{ color: p.colors.accent, fontFamily: font, fontSize: width * 0.035, opacity: spring({ frame: frame - 25, fps }) }}>— {p.author}</div>
    </AbsoluteFill>
  );
}

export function ReviewQuote(p: ReviewQuoteProps) {
  const { fps, durationInFrames } = useVideoConfig();
  const outro = Math.round(2.5 * fps);
  return (
    <AbsoluteFill style={{ background: p.colors.background }}>
      <Sequence durationInFrames={durationInFrames - outro}>
        <Quote p={p} />
      </Sequence>
      <Sequence from={durationInFrames - outro}>
        <Outro appName={p.appName} cta={p.cta} iconUrl={p.iconUrl} colors={p.colors} />
      </Sequence>
    </AbsoluteFill>
  );
}
