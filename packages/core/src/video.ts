/**
 * What core needs from a video engine. `@orbitry/video` (Remotion) implements it; core never
 * imports the engine, so installs without video rendering carry no extra license or dependency.
 */
export interface VideoTemplateInfo {
  id: string;
  name: string;
  description: string;
  /** Props that take a library asset: prop name -> accepted asset kinds. */
  assetProps: Record<string, readonly ('video' | 'image')[]>;
  propsSchema: unknown;
}

export interface VideoRenderer {
  engine: string;
  templates(): VideoTemplateInfo[];
  /** Validate and fill defaults; throw on bad props. */
  validate?(template: string, props: unknown): Record<string, unknown>;
  render(
    template: string,
    props: unknown,
    onProgress?: (fraction: number) => void,
  ): Promise<{ bytes: Uint8Array; mimeType: string; width: number; height: number; durationSeconds: number }>;
}
