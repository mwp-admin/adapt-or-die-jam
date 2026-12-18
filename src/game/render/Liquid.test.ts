import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TUNING } from '../../core/content/schema';
import liquidJson from '../../../data/tuning/liquid.json';
import { LiquidPool, liquidLook } from './Liquid';

const tuning = TUNING.liquid.parse(liquidJson);
const uni = (p: LiquidPool, k: string) => ((p.mesh.material as THREE.ShaderMaterial).uniforms[k] as { value: number }).value;

describe('liquidLook', () => {
  it('a kind overrides the base and inherits the rest', () => {
    const acid = liquidLook(tuning, 'acid');
    expect(acid.bubbles).toBeGreaterThan(tuning.base.bubbles);
    expect(acid.fumeRecipe).toBe('fume');
    expect(acid.lobes).toBe(tuning.base.lobes);
    expect(liquidLook(tuning, 'nonsense')).toEqual(tuning.base);
  });
  it('the spill kind spreads faster than acid and has no bubbles', () => {
    const spill = liquidLook(tuning, 'spill');
    expect(spill.spread).toBeLessThan(liquidLook(tuning, 'acid').spread);
    expect(spill.bubbles).toBe(0);
  });
});

describe('LiquidPool', () => {
  const pool = () => new LiquidPool(liquidLook(tuning, 'acid'), '#9cff3f', 2, 1);

  it('spreads out from nothing, overshoots a little, then settles at full size', () => {
    const p = pool();
    expect(uni(p, 'uSpread')).toBeLessThan(0.01);
    const look = p.look;
    const mid = p.update(look.spread * 0.5, 9, 0);
    const peak = Math.max(...[0.2, 0.4, 0.6, 0.8].map((k) => p.update(look.spread * k, 9, 0)));
    expect(mid).toBeGreaterThan(0.5);
    expect(peak).toBeGreaterThan(1);
    expect(p.update(look.spread * 3, 9, 0)).toBeCloseTo(1, 5);
  });

  it('fades over its last `fade` seconds and is solid before', () => {
    const p = pool();
    const { fade, opacity } = p.look;
    p.update(5, 10, 0);
    expect(uni(p, 'uOpacity')).toBeCloseTo(opacity, 5);
    p.update(5, fade / 2, 0);
    expect(uni(p, 'uOpacity')).toBeCloseTo(opacity / 2, 5);
    p.update(5, 0, 0);
    expect(uni(p, 'uOpacity')).toBe(0);
  });

  it('is sized by its radius, lies flat, and a still pool only runs the clock', () => {
    const p = pool();
    expect(p.mesh.scale.x).toBe(2);
    expect(p.mesh.rotation.x).toBeCloseTo(-Math.PI / 2);
    p.still(3.5);
    expect(uni(p, 'uTime')).toBe(3.5);
    expect(uni(p, 'uSpread')).toBeCloseTo(1, 5);
    expect(uni(p, 'uOpacity')).toBeCloseTo(p.look.opacity, 5);
  });

  it('the square option is only a uniform: a hazard keeps its collision rectangle', () => {
    expect(uni(new LiquidPool(liquidLook(tuning, 'acid'), '#fff', 1, 1, 0.92), 'uSquare')).toBeCloseTo(0.92);
    expect(uni(pool(), 'uSquare')).toBe(0);
  });
});
