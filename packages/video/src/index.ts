import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { FPS, parseProps, templateInfo } from './templates';

export * from './templates';

export interface RenderOutput {
  bytes: Uint8Array;
  mimeType: 'video/mp4';
  width: number;
  height: number;
  durationSeconds: number;
}

export interface RemotionRendererOptions {
  /** Parallel browser tabs per render. Default: Remotion's (half the CPU cores). */
  concurrency?: number;
  /** Use an installed Chrome/Chromium instead of the headless shell Remotion downloads. */
  browserExecutable?: string;
}

/**
 * Renders the templates in ./remotion to H.264 MP4. The first render bundles the compositions
 * with webpack (a few seconds); later renders reuse the bundle.
 */
export function createRemotionRenderer(opts: RemotionRendererOptions = {}) {
  let serveUrl: Promise<string> | null = null;
  const entryPoint = fileURLToPath(new URL('./remotion/Root.tsx', import.meta.url));
  const getBundle = () => (serveUrl ??= bundle({ entryPoint }).catch((err) => {
    serveUrl = null;
    throw err;
  }));

  return {
    engine: 'remotion' as const,
    templates: templateInfo,
    validate: (template: string, props: unknown) => parseProps(template, props) as Record<string, unknown>,

    async render(template: string, rawProps: unknown, onProgress?: (fraction: number) => void): Promise<RenderOutput> {
      const inputProps = parseProps(template, rawProps) as Record<string, unknown>;
      const url = await getBundle();
      const composition = await selectComposition({ serveUrl: url, id: template, inputProps, browserExecutable: opts.browserExecutable ?? null });
      const dir = await mkdtemp(join(tmpdir(), 'orbitry-render-'));
      const outputLocation = join(dir, 'out.mp4');
      try {
        await renderMedia({
          composition,
          serveUrl: url,
          codec: 'h264',
          outputLocation,
          inputProps,
          concurrency: opts.concurrency ?? null,
          browserExecutable: opts.browserExecutable ?? null,
          onProgress: ({ progress }) => onProgress?.(progress),
        });
        return {
          bytes: new Uint8Array(await readFile(outputLocation)),
          mimeType: 'video/mp4',
          width: composition.width,
          height: composition.height,
          durationSeconds: composition.durationInFrames / FPS,
        };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

export type RemotionRenderer = ReturnType<typeof createRemotionRenderer>;
