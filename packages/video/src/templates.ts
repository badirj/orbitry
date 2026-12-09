import { z } from 'zod';

/**
 * Template props. This file has no Remotion import, so the API, MCP server and dashboard can
 * validate props and list templates without loading the renderer.
 */

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #1E1B4B');

export const FORMATS = {
  vertical: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  landscape: { width: 1920, height: 1080 },
} as const;

const common = {
  appName: z.string().trim().min(1).max(40),
  cta: z.string().trim().min(1).max(40).default('Download free'),
  format: z.enum(['vertical', 'square', 'landscape']).default('vertical'),
  colors: z
    .object({ background: color.default('#0F172A'), accent: color.default('#6366F1'), text: color.default('#FFFFFF') })
    .default({ background: '#0F172A', accent: '#6366F1', text: '#FFFFFF' }),
  /** Filled by Orbitry from an asset id: a short-lived URL the renderer can load. */
  iconUrl: z.url().optional(),
};

export const appPromoProps = z.object({
  ...common,
  /** The first 2 seconds decide everything: one short, concrete line. */
  hook: z.string().trim().min(1).max(80),
  features: z.array(z.string().trim().min(1).max(60)).min(1).max(4),
  /** Screen recording or screenshot shown in a phone frame. */
  mediaUrl: z.url().optional(),
  mediaKind: z.enum(['video', 'image']).optional(),
  // Hook 2.2s + outro 2.8s: at least 3s left for the features.
  durationSeconds: z.number().min(8).max(30).default(12),
});

export const reviewQuoteProps = z.object({
  ...common,
  quote: z.string().trim().min(1).max(220),
  author: z.string().trim().max(40).default('App Store review'),
  rating: z.number().int().min(1).max(5).default(5),
  durationSeconds: z.number().min(4).max(15).default(7),
});

export const TEMPLATES = {
  'app-promo': {
    id: 'app-promo',
    name: 'App promo',
    description: 'Hook, feature list over a phone frame with your screen recording or screenshot, then a call to action.',
    schema: appPromoProps,
    /** Props filled from library assets: prop name -> the kind of asset it accepts. */
    assetProps: { mediaUrl: ['video', 'image'], iconUrl: ['image'] },
  },
  'review-quote': {
    id: 'review-quote',
    name: 'Review quote',
    description: 'A store review as social proof: stars, the quote, the app name and a call to action.',
    schema: reviewQuoteProps,
    assetProps: { iconUrl: ['image'] },
  },
} as const;

export type TemplateId = keyof typeof TEMPLATES;
export type AppPromoProps = z.infer<typeof appPromoProps>;
export type ReviewQuoteProps = z.infer<typeof reviewQuoteProps>;

export const FPS = 30;

export function templateInfo() {
  return Object.values(TEMPLATES).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    assetProps: t.assetProps,
    propsSchema: z.toJSONSchema(t.schema, { io: 'input' }),
  }));
}

export function parseProps(template: string, props: unknown) {
  const t = TEMPLATES[template as TemplateId];
  if (!t) throw new Error(`Unknown template ${template}. Known: ${Object.keys(TEMPLATES).join(', ')}`);
  return t.schema.parse(props);
}
