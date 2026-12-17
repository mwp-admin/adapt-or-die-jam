import { describe, expect, it } from 'vitest';
import { Character } from '../../core';
import { CONTENT } from '../testkit';
import { DnaSystem, type DnaTuning, dropOnDeath } from './DnaSystem';

const tuning: DnaTuning = { ...CONTENT.tuning.dna, magnetRadius: 5, magnetSpeed: 10, pickupRadius: 0.5, firstPick: 4, growth: 2, offer: { choices: 3, maxRisky: 1, pause: true, fedLabel: 'fed by', afterDeath: 0.3 }, weightBoost: 4 };
const at = { x: 0, y: 0, z: 0 };

describe('DnaSystem meter', () => {
  it('threshold grows by `growth` per pick; overflow carries over', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.threshold).toBe(4);
    d.add(5);
    expect([d.level, d.pending, d.dna, d.threshold]).toEqual([1, 1, 1, 8]);
    d.add(7);
    expect([d.level, d.pending, d.dna]).toEqual([2, 2, 0]);
  });

  it('one big pickup can earn several picks', () => {
    const d = new DnaSystem(() => tuning);
    d.add(4 + 8 + 3);
    expect([d.pending, d.level, d.dna]).toEqual([2, 2, 3]);
  });

  it('consume spends one pending pick; dropPending forgets the unpicked ones', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.consume()).toBe(false);
    d.add(4 + 8);
    d.consume();
    expect([d.level, d.pending, d.taken]).toEqual([2, 1, 1]);
    d.dropPending();
    expect([d.level, d.pending, d.taken]).toEqual([1, 0, 1]);
  });

  it('reads tuning live (hot reload)', () => {
    let t = tuning;
    const d = new DnaSystem(() => t);
    t = { ...tuning, firstPick: 10 };
    expect(d.threshold).toBe(10);
  });
});

describe('DnaSystem drops', () => {
  it('a drop outside the magnet radius stays put; inside, it flies to the player and is collected', () => {
    const d = new DnaSystem(() => tuning);
    d.drop({ x: 9, y: 0, z: 0 }, 1);
    d.step(0.1, at);
    expect(d.drops[0]!.x).toBe(9);
    d.drops[0]!.x = 3;
    let got = 0;
    for (let i = 0; i < 10 && !got; i++) got = d.step(0.1, at);
    expect(got).toBe(1);
    expect(d.dna).toBe(1);
    expect(d.drops).toHaveLength(0);
  });

  it('never overshoots the player; zero-value drops are ignored', () => {
    const d = new DnaSystem(() => tuning);
    d.drop({ x: 1, y: 0, z: 0 }, 1);
    d.drop({ x: 1, y: 0, z: 0 }, 0);
    expect(d.drops).toHaveLength(1);
    d.step(10, at);
    expect(d.drops[0]!.x).toBe(0);
    expect(d.step(0.1, at)).toBe(1);
  });

  it('vacuum pulls a drop in from any distance', () => {
    const d = new DnaSystem(() => tuning);
    d.drop({ x: 40, y: 0, z: 0 }, 1);
    d.step(0.1, at);
    expect(d.drops[0]!.x).toBe(40);
    d.vacuum = true;
    d.step(0.1, at);
    expect(d.drops[0]!.x).toBeCloseTo(39);
    d.reset();
    expect(d.vacuum).toBe(false);
  });

  it('a pick waits for death skills: closed while dying, and afterDeath seconds after', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.offerReady(0.1, true)).toBe(false);
    expect(d.offerReady(0.1, false)).toBe(false);
    expect(d.offerReady(0.1, false)).toBe(false);
    expect(d.offerReady(0.2, false)).toBe(true);
  });
});

describe('dropOnDeath', () => {
  const germ = CONTENT.characters.get('coccus')!;
  it('a germ drops its dna value where it died; a player does not; the unsubscribe stops it', () => {
    const d = new DnaSystem(() => tuning);
    const ch = new Character('coccus');
    const off = dropOnDeath(d, ch, germ, () => ({ x: 3, y: 0, z: 4 }));
    ch.events.emit('death', { source: null });
    expect(d.drops).toEqual([{ x: 3, y: 0.4, z: 4, value: germ.dna, tags: germ.dnaTags, source: 'coccus', color: (germ.model as { color: string }).color }]);
    off();
    ch.events.emit('death', { source: null });
    expect(d.drops).toHaveLength(1);
    const me = new Character('player');
    dropOnDeath(d, me, CONTENT.characters.get('player')!, () => at);
    me.events.emit('death', { source: null });
    expect(d.drops).toHaveLength(1);
  });
});

describe('you become what you eat', () => {
  it('eating a drop adds its value to every tag; weight is 1 + share x weightBoost; fedText names who fed it', () => {
    const d = new DnaSystem(() => tuning);
    for (let i = 0; i < 3; i++) d.drop(at, 1, ['shelled'], 'coccus');
    d.drop(at, 1, ['toxic'], 'fluke');
    d.step(0.1, at);
    expect(d.share('shelled')).toBeCloseTo(0.75);
    expect(d.weightOf(['shelled'])).toBeCloseTo(1 + 0.75 * 4);
    expect(d.fedText(['shelled', 'x'])).toBe('fed by: coccus ×3');
    expect(d.fedText(['nothing'])).toBeNull();
    d.reset();
    expect(d.share('shelled')).toBe(0);
  });
});
