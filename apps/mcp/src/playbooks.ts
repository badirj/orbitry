import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Playbook {
  name: string;
  description: string;
  body: string;
}

/** playbooks/ at the repo root; ORBITRY_PLAYBOOKS_DIR overrides it. */
function playbooksDir(): string {
  if (process.env.ORBITRY_PLAYBOOKS_DIR) return resolve(process.env.ORBITRY_PLAYBOOKS_DIR);
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../../playbooks');
}

/** Parse a SKILL.md: `---` frontmatter with name and description, then markdown. */
export function parseSkill(text: string): Playbook | null {
  const m = text.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (kv) meta[kv[1]!] = kv[2]!.trim().replace(/^["']|["']$/g, '');
  }
  if (!meta.name || !/^[a-z0-9-]{1,64}$/.test(meta.name) || !meta.description) return null;
  return { name: meta.name, description: meta.description, body: m[2]!.trim() };
}

let cache: Playbook[] | null = null;

export function loadPlaybooks(dir = playbooksDir()): Playbook[] {
  if (cache && dir === playbooksDir()) return cache;
  if (!existsSync(dir)) return [];
  const list = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md')))
    .map((d) => parseSkill(readFileSync(join(dir, d.name, 'SKILL.md'), 'utf8')))
    .filter((p): p is Playbook => p !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  if (dir === playbooksDir()) cache = list;
  return list;
}
