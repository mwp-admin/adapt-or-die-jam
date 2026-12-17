import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatError, loadContent } from './loader';
import { readDataDir } from './readDataDir';

describe('real data/', () => {
  const { content, errors } = loadContent(readDataDir('data'));

  it('loads with zero errors', () => {
    expect(errors.map(formatError)).toEqual([]);
  });

  it('every blueprint adaptation exists, so the DNA offer never rolls a missing one', () => {
    const dir = 'data/meta/blueprints';
    for (const f of readdirSync(dir)) {
      const bp = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
      if (bp.adaptation) expect(content!.adaptations.has(bp.adaptation), `${f} → ${bp.adaptation}`).toBe(true);
    }
  });
});
