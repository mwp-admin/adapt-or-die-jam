import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TUNING } from '../../core/content/schema';
import groundJson from '../../../data/tuning/groundaoe.json';
import { GroundAoe, groundAoeLook } from './GroundAoe';

const tuning = TUNING.groundaoe.parse(groundJson);

/** a stand-in for Particles that records what was asked for */
function recorder() {
  const calls: { recipe: string; scale?: number }[] = [];
  return { calls, emit: (recipe: string, _at: unknown, o?: { scale?: number }) => void calls.push({ recipe, scale: o?.scale }) };
}

// the crack texture is painted on a canvas, which the node test env doesn't have
beforeEach(() => {
  const g2d = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('groundAoeLook', () => {
  it('only the named cues are slams, with the base filled in', () => {
    expect(groundAoeLook(tuning, 'swing')).toBeNull();
    const look = groundAoeLook(tuning, 'shockwave')!;
    expect(look.crack.rays).toBe(tuning.base.crack.rays);
    expect(look.ring).toBe('shockwave');
  });
  it('a cue can override a part without losing the rest', () => {
    const t = { ...tuning, cues: { ...tuning.cues, boom: { crack: { rays: 14 }, debris: { base: 30 } } } };
    const look = groundAoeLook(t, 'boom')!;
    expect(look.crack.rays).toBe(14);
    expect(look.crack.width).toBe(tuning.base.crack.width);
    expect(look.debris.base).toBe(30);
    expect(look.debris.perMetre).toBe(tuning.base.debris.perMetre);
  });
});

describe('GroundAoe', () => {
  const at = { x: 1, y: 0, z: 2 };

  it('a slam leaves a crack decal and throws chunks, plus the ring and the dust', () => {
    const scene = new THREE.Scene();
    const rec = recorder();
    const aoe = new GroundAoe(scene, () => tuning, rec);
    expect(aoe.has('shockwave')).toBe(true);
    expect(aoe.has('swing')).toBe(false);
    aoe.play('shockwave', at, 4, '#c69bff');
    const decals = scene.children.filter((o) => (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry);
    expect(decals).toHaveLength(1);
    expect(scene.children.length).toBeGreaterThan(1 + 8); // decal + chunks
    expect(rec.calls.map((c) => c.recipe)).toEqual(['shockwave', 'slam_dust']);
    expect(rec.calls[0]!.scale).toBeGreaterThan(1); // a bigger strike, a bigger ring
  });

  it('the crack shoots out, holds, fades and everything is cleaned up', () => {
    const scene = new THREE.Scene();
    const aoe = new GroundAoe(scene, () => tuning);
    aoe.play('shockwave', at, 4);
    const decal = scene.children.find((o) => (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry) as THREE.Mesh;
    expect(decal.scale.x).toBeLessThan(0.1);
    aoe.update(tuning.base.crack.grow);
    expect(decal.scale.x).toBeCloseTo(4 * tuning.base.crack.reach, 3);
    aoe.update(tuning.base.crack.hold / 2);
    expect((decal.material as THREE.MeshBasicMaterial).opacity).toBe(1);
    aoe.update(tuning.base.crack.hold / 2 + tuning.base.crack.fade / 2);
    expect((decal.material as THREE.MeshBasicMaterial).opacity).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 40; i++) aoe.update(0.1);
    expect(aoe.count).toBe(0);
    expect(scene.children).toHaveLength(0);
  });

  it('a small blast is a splash: no crack under minRadius, but still the ring and chunks', () => {
    const scene = new THREE.Scene();
    const rec = recorder();
    const aoe = new GroundAoe(scene, () => tuning, rec);
    aoe.play('shockwave', at, 2.2);
    expect(scene.children.some((o) => (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry)).toBe(false);
    expect(scene.children.length).toBeGreaterThan(5);
    expect(rec.calls[0]!.recipe).toBe('shockwave');
  });

  it('chunks land on the floor and never sink through it; a cue may add its own shake', () => {
    const scene = new THREE.Scene();
    const shakes: number[] = [];
    const t = { ...tuning, base: { ...tuning.base, shake: 0.6 } };
    const aoe = new GroundAoe(scene, () => t, undefined, (a) => shakes.push(a));
    aoe.play('shockwave', at, 4);
    expect(shakes).toEqual([0.6]);
    for (let i = 0; i < 20; i++) {
      aoe.update(0.03);
      for (const o of scene.children) if (!((o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry)) expect(o.position.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('clear() drops everything at once (room restart)', () => {
    const scene = new THREE.Scene();
    const aoe = new GroundAoe(scene, () => tuning);
    aoe.play('shockwave', at, 4);
    aoe.clear();
    expect(scene.children).toHaveLength(0);
    expect(aoe.count).toBe(0);
  });
});
