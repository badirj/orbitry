import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Dockerfile', () => {
  it('copies every workspace package.json before npm ci', () => {
    const docker = readFileSync('Dockerfile', 'utf8');
    const root = JSON.parse(readFileSync('package.json', 'utf8')) as { workspaces: string[] };
    const dirs = root.workspaces.flatMap((pattern) => {
      const base = pattern.replace(/\/\*$/, '');
      return readdirSync(base)
        .map((d) => `${base}/${d}`)
        .filter((d) => existsSync(`${d}/package.json`));
    });
    expect(dirs.length).toBeGreaterThan(20);
    const missing = dirs.filter((d) => !docker.includes(`COPY ${d}/package.json ${d}/`));
    expect(missing).toEqual([]);
  });
});
