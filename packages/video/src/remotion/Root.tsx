import type { ComponentType } from 'react';
import { Composition, registerRoot } from 'remotion';
import { FORMATS, FPS, TEMPLATES, type TemplateId } from '../templates';
import { AppPromo } from './AppPromo';
import { ReviewQuote } from './ReviewQuote';

const COMPONENTS: Record<TemplateId, ComponentType<any>> = {
  'app-promo': AppPromo,
  'review-quote': ReviewQuote,
};

function Root() {
  return (
    <>
      {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => {
        const t = TEMPLATES[id];
        // Defaults only for the Studio preview; real renders pass validated props.
        const defaults = t.schema.parse(
          id === 'app-promo'
            ? { appName: 'Habits', hook: 'Stop breaking streaks', features: ['Daily reminders', 'Home screen widgets', 'Private by design'] }
            : { appName: 'Habits', quote: 'The only habit app I kept using past week two.' },
        );
        return (
          <Composition
            key={id}
            id={id}
            component={COMPONENTS[id]}
            fps={FPS}
            width={FORMATS.vertical.width}
            height={FORMATS.vertical.height}
            durationInFrames={Math.round(defaults.durationSeconds * FPS)}
            defaultProps={defaults}
            calculateMetadata={({ props }) => {
              const p = props as { format: keyof typeof FORMATS; durationSeconds: number };
              return { ...FORMATS[p.format], durationInFrames: Math.round(p.durationSeconds * FPS) };
            }}
          />
        );
      })}
    </>
  );
}

registerRoot(Root);
