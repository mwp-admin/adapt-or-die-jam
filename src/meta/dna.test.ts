import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from './loader';
import { rollDnaOffer } from './dna';
import { Town } from './town';

const town = () => new Town(loadMeta(readDataDir('data/meta')).meta!);
/** deterministic rng that walks a fixed sequence */
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};
const max3 = () => 3;

describe('rollDnaOffer', () => {
  it('offers 3 distinct adaptations from the starter pool', () => {
    const t = town();
    for (let s = 0; s < 20; s++) {
      const offer = rollDnaOffer(t, { owned: [], maxRank: max3, rng: seq(0.9, s / 20, 0.3, 0.6) });
      expect(offer).toHaveLength(3);
      expect(new Set(offer.map((c) => c.id)).size).toBe(3);
      for (const c of offer) {
        expect(t.adaptationPool()).toContain(c.id);
        expect(c).toMatchObject({ kind: 'adaptation', rank: 1, upgrade: false });
      }
    }
  });

  it('owned adaptations come as rank-ups; adaptations at max rank are left out', () => {
    const t = town();
    const pool = t.adaptationPool();
    const owned = [{ id: pool[0]!, rank: 1 }, { id: pool[1]!, rank: 3 }];
    for (let s = 0; s < 20; s++) {
      const offer = rollDnaOffer(t, { owned, maxRank: max3, count: 6, rng: seq(0.9, s / 20, 0.5) });
      expect(offer.map((c) => c.id)).not.toContain(pool[1]);
      expect(offer).toHaveLength(pool.length - 1);
      expect(offer.find((c) => c.id === pool[0])).toMatchObject({ rank: 2, upgrade: true });
    }
  });

  it('is empty when everything is maxed and no special is built', () => {
    const t = town();
    const owned = t.adaptationPool().map((id) => ({ id, rank: 3 }));
    expect(rollDnaOffer(t, { owned, maxRank: max3 })).toEqual([]);
  });

  it('may offer one special once built, never the one already in Q', () => {
    const t = town();
    t.debugUnlockAll();
    const withSpecial = rollDnaOffer(t, { owned: [], maxRank: max3, rng: seq(0, 0, 0.5) });
    expect(withSpecial.filter((c) => c.kind === 'special')).toHaveLength(1);
    expect(withSpecial[0]).toMatchObject({ kind: 'special', rank: 1, upgrade: false });
    expect(t.specialPool()).toContain(withSpecial[0]!.id);
    expect(withSpecial).toHaveLength(3);

    const noSpecial = rollDnaOffer(t, { owned: [], maxRank: max3, rng: seq(0.99, 0.5) });
    expect(noSpecial.every((c) => c.kind === 'adaptation')).toBe(true);

    const q = t.specialPool();
    const again = rollDnaOffer(t, { owned: [], maxRank: max3, special: q[0], rng: seq(0, 0, 0.5) });
    expect(again.map((c) => c.id)).not.toContain(q[0]);
  });

  it('falls back to a special when no adaptation is left to offer', () => {
    const t = town();
    t.debugUnlockAll();
    const owned = t.adaptationPool().map((id) => ({ id, rank: 3 }));
    const offer = rollDnaOffer(t, { owned, maxRank: max3, rng: seq(0.99) });
    expect(offer).toHaveLength(1);
    expect(offer[0]!.kind).toBe('special');
  });
});
