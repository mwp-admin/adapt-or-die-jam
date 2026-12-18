import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TUNING } from '../../core/content/schema';
import telegraphJson from '../../../data/tuning/telegraph.json';
import liquidJson from '../../../data/tuning/liquid.json';
import type { Zone } from '../combat/Transients';
import { Hazards } from './Hazards';

const telegraph = TUNING.telegraph.parse(telegraphJson);
const liquid = TUNING.liquid.parse(liquidJson);

// the flat puddle texture is painted on a canvas, which the node test env doesn't have
beforeEach(() => {
  const g2d = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
});
afterEach(() => vi.unstubAllGlobals());

const zone = (over: Partial<Zone> = {}): Zone => ({ kind: 'zone', def: {}, x: 1, y: 0, z: 2, radius: 3, time: 5, life: 5, color: '#b6ff3a', ...over }) as unknown as Zone;

describe('Hazards zones as liquid', () => {
  it('an acid zone is a wobbling liquid pool that spreads out, with bubbles and fumes once it has settled', () => {
    const scene = new THREE.Scene();
    const emitted: string[] = [];
    const h = new Hazards(scene, () => telegraph, { emit: (r) => void emitted.push(r) }, undefined, () => liquid);
    const z = zone();
    h.sync([], [z], 0.016, 0);
    const mesh = scene.children[0] as THREE.Mesh;
    expect(mesh.material).toBeInstanceOf(THREE.ShaderMaterial);
    const spread = () => (mesh.material as THREE.ShaderMaterial).uniforms.uSpread!.value as number;
    expect(spread()).toBeLessThan(0.1);
    z.time = z.life - 0.1;
    h.sync([], [z], 0.1, 0.1);
    expect(spread()).toBeGreaterThan(0.1);
    // settled: bubbles pop and fumes rise
    for (let i = 0; i < 60; i++) {
      z.time = z.life - 1 - i * 0.02;
      h.sync([], [z], 0.05, 1 + i * 0.05);
    }
    expect(emitted).toContain('puddle_tick');
    expect(emitted).toContain('fume');
  });

  it('fades near its end, and is removed (and its material freed) when the sim drops it', () => {
    const scene = new THREE.Scene();
    const h = new Hazards(scene, () => telegraph, undefined, undefined, () => liquid);
    const z = zone();
    h.sync([], [z], 0.016, 0);
    const mesh = scene.children[0] as THREE.Mesh;
    const op = () => (mesh.material as THREE.ShaderMaterial).uniforms.uOpacity!.value as number;
    z.time = 3;
    h.sync([], [z], 0.5, 2);
    const solid = op();
    z.time = liquid.base.fade / 2;
    h.sync([], [z], 0.5, 3);
    expect(op()).toBeLessThan(solid);
    h.sync([], [], 0.5, 4);
    expect(scene.children).toHaveLength(0);
    expect(h.count).toBe(0);
  });

  it('a zone can name another liquid kind', () => {
    const scene = new THREE.Scene();
    const h = new Hazards(scene, () => telegraph, undefined, undefined, () => ({ ...liquid, kinds: { ...liquid.kinds, slime: { lobes: 9 } } }));
    h.sync([], [zone({ def: { liquid: 'slime' } as never })], 0.016, 0);
    expect(((scene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uLobes!.value).toBe(9);
  });

  it('without the liquid look a zone is still the flat puddle', () => {
    const scene = new THREE.Scene();
    const h = new Hazards(scene, () => telegraph);
    h.sync([], [zone()], 0.016, 0);
    expect(((scene.children[0] as THREE.Mesh).material as THREE.Material).type).toBe('MeshBasicMaterial');
  });
});
