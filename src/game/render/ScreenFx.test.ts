import { describe, expect, it } from 'vitest';
import screen from '../../../data/tuning/screen.json';
import type { ScreenTuning } from '../../core/content/schema';
import { ScreenFx } from './ScreenFx';

const make = (): ScreenFx => new ScreenFx(() => screen as unknown as ScreenTuning);

describe('ScreenFx', () => {
  it('is calm until the player is hurt', () => {
    const fx = make();
    fx.update(0.1);
    expect(fx.values()).toEqual({ edge: 0, chroma: 0, saturation: 1 });
  });

  it('flashes on a hit, then fades out', () => {
    const fx = make();
    fx.hurt(30);
    expect(fx.values().edge).toBeCloseTo(screen.hurt.peak);
    expect(fx.values().saturation).toBeCloseTo(screen.hurt.desat.to);
    expect(fx.values().chroma).toBeCloseTo(screen.hurt.chroma.px);
    fx.update(screen.hurt.duration + 0.01);
    expect(fx.values()).toEqual({ edge: 0, chroma: 0, saturation: 1 });
  });

  it('a bigger hit flashes harder and shakes more', () => {
    const small = make();
    const big = make();
    const shakeSmall = small.hurt(5);
    const shakeBig = big.hurt(60);
    expect(small.values().edge).toBeGreaterThan(0);
    expect(big.values().edge).toBeGreaterThan(small.values().edge);
    expect(shakeBig).toBeGreaterThan(shakeSmall);
  });

  it('a small hit during a big flash does not weaken it', () => {
    const fx = make();
    fx.hurt(30);
    fx.update(0.05);
    const before = fx.values().edge;
    fx.hurt(2);
    expect(fx.values().edge).toBeGreaterThanOrEqual(before);
  });

  it('pulses at low HP and gets stronger as HP falls', () => {
    const peak = (frac: number): number => {
      const fx = make();
      fx.setHp(frac);
      let m = 0;
      for (let i = 0; i < 200; i++) {
        fx.update(0.01);
        m = Math.max(m, fx.values().edge);
      }
      return m;
    };
    expect(peak(0.9)).toBe(0);
    expect(peak(0.25)).toBeGreaterThan(0);
    expect(peak(0.05)).toBeGreaterThan(peak(0.25));
  });

  it('reset calms everything', () => {
    const fx = make();
    fx.setHp(0.1);
    fx.hurt(40);
    fx.reset();
    fx.update(0.1);
    expect(fx.values().edge).toBe(0);
  });
});
