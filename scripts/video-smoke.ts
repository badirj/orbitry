/** Renders each template once to .data/renders to check the Remotion setup end to end. */
import { mkdir, writeFile } from 'node:fs/promises';
import { createRemotionRenderer } from '@orbitry/video';

const renderer = createRemotionRenderer();
await mkdir('.data/renders', { recursive: true });
const jobs = [
  { template: 'app-promo', props: { appName: 'Habits', hook: 'Stop breaking streaks', features: ['Daily reminders', 'Widgets'], format: 'square', durationSeconds: 8 } },
  { template: 'review-quote', props: { appName: 'Habits', quote: 'The only habit app I kept using past week two.', format: 'square', durationSeconds: 4 } },
];
for (const j of jobs) {
  const started = Date.now();
  let last = 0;
  const out = await renderer.render(j.template, j.props, (p) => {
    if (p - last >= 0.25) console.log(`${j.template}: ${Math.round(p * 100)}%`), (last = p);
  });
  const file = `.data/renders/${j.template}.mp4`;
  await writeFile(file, out.bytes);
  console.log(`${j.template}: ${out.width}x${out.height}, ${out.durationSeconds}s, ${(out.bytes.length / 1024).toFixed(0)} KB in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${file}`);
}
