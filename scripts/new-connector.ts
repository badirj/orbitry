/**
 * Scaffold a community connector: npm run connector:new -- <id> "<Name>" [--out dir]
 * Creates a standalone package from templates/connector with a passing contract test.
 */
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args.splice(outIdx, 2)[1]! : 'connectors-local';
const [id, name = id, author = 'you'] = args;
if (!id || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) {
  console.error('Usage: npm run connector:new -- <id> "<Name>" [author] [--out dir]   (id: lowercase letters, digits, dashes)');
  process.exit(1);
}
const dest = resolve(out, id);
if (existsSync(dest)) {
  console.error(`${dest} already exists`);
  process.exit(1);
}
cpSync(resolve('templates/connector'), dest, { recursive: true });
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
for (const file of walk(dest)) {
  const text = readFileSync(file, 'utf8').replaceAll('__ID__', id).replaceAll('__NAME__', name!).replaceAll('__AUTHOR__', author!);
  writeFileSync(file, text);
}
console.log(`Created ${dest}
Next:
  1. Edit ${join(dest, 'src/index.ts')}
  2. npx vitest run ${join(out, id)}
  3. ORBITRY_CONNECTORS=./${out}/${id}/src/index.ts npm run dev`);
