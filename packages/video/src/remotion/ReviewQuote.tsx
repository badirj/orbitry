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
            <span key={i} style={{ fontSize: width * 0.08, color: i < p.rating ? '#FBBF24' : '#475569', transform: `scale(${s})`, display: 'inline-block' }}>
              ★
            </span>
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
