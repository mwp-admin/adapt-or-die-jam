// Node-only: reads data/**/*.json for tests and tools. The game uses import.meta.glob instead.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export function readDataDir(dir: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) out[relative(dir, p).split('\\').join('/')] = JSON.parse(readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out;
}
