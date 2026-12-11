import { AbsoluteFill, Img, interpolate, OffthreadVideo, Sequence, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { AppPromoProps } from '../templates';

const font = 'Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function Hook({ text, color }: { text: string; color: string }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 14 } });
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: width * 0.08 }}>
      <div
        style={{
          color,
          fontFamily: font,
          fontWeight: 800,
          fontSize: width * 0.085,
          lineHeight: 1.1,
          textAlign: 'center',
          transform: `scale(${0.8 + s * 0.2}) translateY(${(1 - s) * 60}px)`,
          opacity: s,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
}

function Phone({ url, kind, accent }: { url?: string; kind?: 'video' | 'image'; accent: string }) {
  const { width, height } = useVideoConfig();
  const h = Math.min(height * 0.62, width * 1.25);
  const w = h * 0.48;
  return (
    <div
      style={{
        width: w,
        height: h,
        borderRadius: w * 0.12,
        border: `${w * 0.03}px solid #111`,
        overflow: 'hidden',
        background: accent,
        boxShadow: '0 40px 80px rgba(0,0,0,0.45)',
      }}
    >
      {url && kind === 'video' && <OffthreadVideo src={url} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
      {url && kind !== 'video' && <Img src={url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
    </div>
  );
}

function Features({ p }: { p: AppPromoProps }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const landscape = width > height;
  return (
    <AbsoluteFill
      style={{
        flexDirection: landscape ? 'row' : 'column',
        justifyContent: 'center',
        alignItems: 'center',
        gap: width * 0.05,
        padding: width * 0.06,
      }}
    >
      <Phone url={p.mediaUrl} kind={p.mediaKind} accent={p.colors.accent} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: width * 0.02 }}>
        {p.features.map((f, i) => {
          const s = spring({ frame: frame - i * 12, fps, config: { damping: 16 } });
          return (
            <div
              key={f}
              style={{
                color: p.colors.text,
                fontFamily: font,
                fontWeight: 700,
                fontSize: width * (landscape ? 0.03 : 0.05),
                opacity: s,
                transform: `translateX(${(1 - s) * -80}px)`,
              }}
            >
              <svg viewBox="0 0 24 24" width="1em" height="1em" style={{ marginRight: '0.35em', verticalAlign: '-0.12em' }} fill="none" stroke={p.colors.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              {f}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

export function Outro({ appName, cta, iconUrl, colors }: Pick<AppPromoProps, 'appName' | 'cta' | 'iconUrl' | 'colors'>) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 12 } });
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', gap: width * 0.04, flexDirection: 'column' }}>
      {iconUrl && <Img src={iconUrl} style={{ width: width * 0.22, height: width * 0.22, borderRadius: width * 0.05, transform: `scale(${s})` }} />}
      <div style={{ color: colors.text, fontFamily: font, fontWeight: 800, fontSize: width * 0.08 }}>{appName}</div>
      <div
        style={{
          background: colors.accent,
          color: colors.text,
          fontFamily: font,
          fontWeight: 700,
          fontSize: width * 0.05,
          padding: `${width * 0.025}px ${width * 0.07}px`,
          borderRadius: width,
          transform: `scale(${0.9 + 0.1 * Math.sin(frame / 6)})`,
        }}
      >
        {cta}
      </div>
    </AbsoluteFill>
  );
}

export function AppPromo(p: AppPromoProps) {
  const { fps, durationInFrames } = useVideoConfig();
  const frame = useCurrentFrame();
  const hook = Math.round(2.2 * fps);
  const outro = Math.round(2.8 * fps);
  const middle = durationInFrames - hook - outro;
  // A slow background drift keeps static frames from looking frozen.
  const shift = interpolate(frame, [0, durationInFrames], [0, 30]);
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(${160 + shift}deg, ${p.colors.background} 0%, ${p.colors.background} 55%, ${p.colors.accent} 160%)`,
      }}
    >
      <Sequence durationInFrames={hook}>
        <Hook text={p.hook} color={p.colors.text} />
      </Sequence>
      <Sequence from={hook} durationInFrames={middle}>
        <Features p={p} />
      </Sequence>
      <Sequence from={hook + middle}>
        <Outro appName={p.appName} cta={p.cta} iconUrl={p.iconUrl} colors={p.colors} />
      </Sequence>
    </AbsoluteFill>
  );
}
