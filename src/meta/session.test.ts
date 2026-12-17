import { beforeEach, describe, expect, it } from 'vitest';
import { getTown, prettifyId, resetTownForTests, skillName } from './session';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('session', () => {
  beforeEach(resetTownForTests);
  it('returns the same Town every call and loads real data/meta', () => {
    const s = memory();
    const t = getTown(s);
    expect(getTown(s)).toBe(t);
    expect(t.meta.buildings.size).toBeGreaterThan(0);
  });
  it('names skills: prettified id as fallback', () => {
    expect(prettifyId('heavy_slam')).toBe('Heavy Slam');
    expect(skillName('heavy_slam')).toBe('Heavy Slam');
  });
});
