import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ShowcaseData } from './data';

const data = JSON.parse(readFileSync('public/samples/showcase.json', 'utf8')) as ShowcaseData;

describe('public/samples/showcase.json models', () => {
  it('has unique ids', () => {
    const ids = data.models.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('points at files that exist', () => {
    for (const m of data.models) {
      for (const f of [m.glb, m.thumb]) if (f) expect(existsSync(`public/${f}`), `${m.id}: ${f}`).toBe(true);
    }
  });
  it('has a positive radius', () => {
    for (const m of data.models) expect(m.radius).toBeGreaterThan(0);
  });
});
