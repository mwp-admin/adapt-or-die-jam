import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Character } from '../../core';
import { TUNING } from '../../core/content/schema';
import telegraphJson from '../../../data/tuning/telegraph.json';
import killpopJson from '../../../data/tuning/killpop.json';
import impactJson from '../../../data/tuning/impact.json';
import liquidJson from '../../../data/tuning/liquid.json';
import { Fx } from './Fx';

const killpop = TUNING.killpop.parse(killpopJson);
const telegraph = TUNING.telegraph.parse(telegraphJson);
const impact = TUNING.impact.parse(impactJson);

function body() {
  const view = new THREE.Group();
  view.add(new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshStandardMaterial()));
  const ch = {} as Character; // Fx only uses it as a key
  return { view, ch };
}

/** a stand-in for Particles that records what was asked for */
function recorder() {
  const calls: { recipe: string; at: { x: number; y: number; z: number }; opts?: import('./ParticleSim').EmitOpts }[] = [];
  return { calls, emit: (recipe: string, at: { x: number; y: number; z: number }, opts?: import('./ParticleSim').EmitOpts) => void calls.push({ recipe, at, opts }) };
}

describe('Fx revive', () => {
  it('binding again after a pop puts the body back (restart showed an invisible cell)', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, ch } = body();
    fx.bind(ch, view);
    fx.play('pop', ch, { duration: 0.25 });
    fx.update(0.5);
    expect(view.scale.x).toBeLessThan(0.01);
    fx.bind(ch, view);
    expect(view.scale.x).toBe(1);
  });
  it('clears a leftover glow on revive', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, ch } = body();
    fx.bind(ch, view);
    fx.setCharge(ch, 1);
    fx.bind(ch, view);
    const m = (view.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(m.emissiveIntensity).toBe(0);
    expect(view.scale.x).toBe(1);
  });
});

describe('Fx gibs', () => {
  it('a kill throws chunks and goo, leaves stains, and cleans everything up', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene);
    const { view, ch } = body();
    scene.add(view);
    fx.bind(ch, view);
    const before = scene.children.length;
    fx.play('gibs', ch, {});
    expect(scene.children.length).toBeGreaterThan(before + 10);
    for (let i = 0; i < 60; i++) fx.update(0.1); // 6 s: past chunks, drops and stain life
    expect(scene.children.length).toBe(before);
  });
});

describe('Fx death spill (liquid)', () => {
  const liquid = TUNING.liquid.parse(liquidJson);
  const pools = (scene: THREE.Scene) => scene.children.filter((o) => (o as THREE.Mesh).material instanceof THREE.ShaderMaterial) as THREE.Mesh[];

  it('a kill spills real liquid, not flat discs: it spreads, wobbles on the fx clock, fades, and is cleaned up', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene, { liquid: () => liquid });
    const { view, ch } = body();
    scene.add(view);
    fx.bind(ch, view);
    fx.play('gibs', ch, {});
    const spill = pools(scene);
    expect(spill.length).toBeGreaterThan(3); // the big splat and its droplets
    const u = (m: THREE.Mesh, k: string) => ((m.material as THREE.ShaderMaterial).uniforms[k] as { value: number }).value;
    fx.update(0.05);
    const early = u(spill[0]!, 'uSpread');
    fx.update(0.5);
    expect(u(spill[0]!, 'uSpread')).toBeGreaterThan(early);
    expect(u(spill[0]!, 'uTime')).toBeCloseTo(0.55, 5);
    for (let i = 0; i < 60; i++) fx.update(0.1);
    expect(pools(scene)).toHaveLength(0);
    expect(scene.children.length).toBe(1); // just the body
  });

  it('keeps no more than the liquid cap on the floor', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene, { liquid: () => liquid });
    for (let i = 0; i < 30; i++) {
      const { view, ch } = body();
      scene.add(view);
      fx.bind(ch, view);
      fx.play('gibs', ch, {});
    }
    expect(pools(scene).length).toBeLessThanOrEqual(72);
  });
});

describe('Fx kill pop', () => {
  it('a kill sends a shockwave that grows with the body, lights the shared light, and cleans up', () => {
    const scene = new THREE.Scene();
    const sprites = recorder();
    const fx = new Fx(scene, { killPop: () => killpop, light: true, particles: sprites });
    const light = scene.children.find((c) => c instanceof THREE.PointLight) as THREE.PointLight;
    expect(light.intensity).toBe(0);
    const small = body();
    const big = body();
    big.view.children[0]!.scale.setScalar(2); // bind resets the view scale, so grow the mesh
    for (const b of [small, big]) {
      scene.add(b.view);
      fx.bind(b.ch, b.view);
    }
    const before = scene.children.length;
    fx.play('kill_pop', small.ch, {});
    fx.update(0.05);
    const smallR = sprites.calls.find((c) => c.recipe === 'shockwave')!.opts!.scale!;
    expect(light.intensity).toBeGreaterThan(0);
    fx.update(1);
    expect(scene.children.length).toBe(before);
    expect(light.intensity).toBe(0);
    sprites.calls.length = 0;
    fx.play('kill_pop', big.ch, {});
    expect(sprites.calls.find((c) => c.recipe === 'shockwave')!.opts!.scale!).toBeGreaterThan(smallR * 1.5);
  });

  it('without the look, or without the light (?lowfx), it does nothing extra', () => {
    const scene = new THREE.Scene();
    const none = new Fx(scene);
    const { view, ch } = body();
    scene.add(view);
    none.bind(ch, view);
    none.play('kill_pop', ch, {});
    expect(scene.children).toHaveLength(1);
    const noLight = new Fx(new THREE.Scene(), { killPop: () => killpop });
    noLight.bind(ch, view);
    noLight.play('kill_pop', ch, {});
    expect(() => noLight.update(1)).not.toThrow();
  });
});

describe('Fx telegraph', () => {
  /** a character whose action can be swapped, so a cut wind-up can be simulated */
  const winding = () => {
    const ac = { current: {} as object | null };
    const ch = { find: () => ac } as unknown as Character;
    return { ac, ch };
  };
  const setup = () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene, { telegraph: () => telegraph });
    const { view } = body();
    const { ac, ch } = winding();
    scene.add(view);
    fx.bind(ch, view);
    return { scene, fx, ac, ch, before: scene.children.length };
  };

  it('fills toward the strike, pulses its edge, flashes when it lands, then cleans up', () => {
    const { scene, fx, ch, before } = setup();
    fx.play('telegraph', ch, { duration: 0.5, radius: 3, arc: 120 });
    expect(fx.isTelegraphing(ch)).toBe(true);
    const holder = scene.children[before] as THREE.Group;
    const [zone, fill, edge, land] = holder.children as THREE.Mesh[];
    fx.update(0.25);
    const half = fill!.scale.x;
    expect(half).toBeCloseTo(1.5, 1);
    const opacities = new Set<number>();
    for (let i = 0; i < 20; i++) {
      fx.update(0.01);
      opacities.add((edge!.material as THREE.MeshBasicMaterial).opacity);
    }
    expect(opacities.size).toBeGreaterThan(5); // the edge pulses
    expect(fill!.scale.x).toBeGreaterThan(half);
    fx.update(0.1); // wind-up over: the zone gives way to the white flash
    expect(fx.isTelegraphing(ch)).toBe(false);
    expect(land!.visible).toBe(true);
    expect((land!.material as THREE.MeshBasicMaterial).opacity).toBeGreaterThan(0);
    fx.update(1);
    expect(scene.children.length).toBe(before);
  });

  it('a cut wind-up shows no landing flash and disappears at once', () => {
    const { scene, fx, ac, ch, before } = setup();
    fx.play('telegraph', ch, { duration: 0.5, radius: 3, arc: 120 });
    ac.current = {}; // stagger: another action took over
    fx.update(0.1);
    expect(fx.isTelegraphing(ch)).toBe(false);
    expect((scene.children[before] as THREE.Group).visible).toBe(false);
    fx.update(0.5);
    expect(scene.children.length).toBe(before);
  });

  it('a full circle (bloater) has no side strips and the look is optional', () => {
    const { scene, fx, ch, before } = setup();
    fx.play('telegraph', ch, { duration: 0.2, radius: 2, arc: 360 });
    expect(scene.children[before]).toBeDefined();
    const bare = new Fx(new THREE.Scene());
    const w = winding();
    bare.bind(w.ch, body().view);
    bare.play('telegraph', w.ch, { duration: 0.2 });
    expect(bare.isTelegraphing(w.ch)).toBe(true); // still tracked for the off-screen alert, just not drawn
    bare.update(1);
    expect(bare.isTelegraphing(w.ch)).toBe(false);
  });
});

describe('Fx hit flash on a translucent membrane', () => {
  const membrane = () => {
    const view = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.8 });
    view.add(new THREE.Mesh(new THREE.SphereGeometry(1), mat));
    return { view, mat, ch: {} as Character };
  };
  const hit = { amount: 10, dir: { x: 1, z: 0 }, quiet: false };
  // the floating damage number draws on a canvas, which the node test env doesn't have
  beforeEach(() => {
    const g2d = new Proxy({}, { get: () => () => {}, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('the player flashes hot and goes opaque, then the opacity comes back', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, mat, ch } = membrane();
    fx.bind(ch, view);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(0.01);
    expect(mat.emissive.r).toBeGreaterThan(mat.emissive.b); // warm, not white-on-white
    expect(mat.emissiveIntensity).toBeLessThanOrEqual(0.8); // hitFlash.peak: warm, not blown out
    expect(mat.emissiveIntensity).toBeGreaterThan(0.6);
    expect(mat.opacity).toBeGreaterThan(0.85);
    fx.update(0.5);
    expect(mat.emissiveIntensity).toBe(0);
    expect(mat.opacity).toBeCloseTo(0.8);
  });
  it('turns the cyan rim down while the player flashes, then restores it', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, mat, ch } = membrane();
    const rimScale = { value: 1 };
    mat.userData.rimScale = rimScale;
    fx.bind(ch, view);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(0.01);
    expect(rimScale.value).toBe(0.25); // hitFlash.rimMul
    fx.update(0.5);
    expect(rimScale.value).toBe(1);
  });
  it('tints the body colour toward the flash colour, then restores it', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, mat, ch } = membrane();
    const base = mat.color.clone();
    fx.bind(ch, view);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(0.01);
    expect(mat.color.r).toBeGreaterThan(base.r + 0.3); // hitFlash.bodyTint toward #ff4a10
    expect(mat.color.b).toBeLessThan(base.b);
    fx.update(0.5);
    expect(mat.color.getHex()).toBe(base.getHex());
  });
  it('overlapping hits do not leave the membrane more opaque', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, mat, ch } = membrane();
    fx.bind(ch, view);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(0.1);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(1);
    expect(mat.opacity).toBeCloseTo(0.8);
  });
});

describe('Fx dim (the i-frame blink)', () => {
  const hit = { amount: 10, dir: { x: 1, z: 0 }, quiet: false, onPlayer: true };
  const setup = () => {
    const g2d = new Proxy({}, { get: () => () => {}, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
    const mat = new THREE.MeshStandardMaterial({ transparent: false, opacity: 1 });
    const view = new THREE.Group();
    view.add(new THREE.Mesh(new THREE.SphereGeometry(1), mat));
    const ch = {} as Character;
    const fx = new Fx(new THREE.Scene(), { hitFlash: () => ({ color: '#ff6a3a', peak: 0.8, duration: 0.15, rimMul: 1, bodyTint: 0 }) });
    fx.bind(ch, view);
    return { fx, mat, ch, view };
  };
  afterEach(() => vi.unstubAllGlobals());
  it('dims the body to a fraction of its opacity, keeps it visible, and puts it back', () => {
    const { fx, mat, ch, view } = setup();
    fx.dim(ch, 0.35);
    fx.update(0.016);
    expect(mat.opacity).toBeCloseTo(0.35);
    expect(mat.transparent).toBe(true);
    expect(view.visible).toBe(true);
    fx.dim(ch, 1);
    fx.update(0.016);
    expect(mat.opacity).toBe(1);
    expect(mat.transparent).toBe(false);
  });
  it('stays solid while the hit flash plays, then dims', () => {
    const { fx, mat, ch } = setup();
    fx.hit(ch, hit);
    fx.dim(ch, 0.35);
    fx.update(0.05);
    expect(mat.opacity).toBe(1);
    expect(mat.emissiveIntensity).toBeGreaterThan(0);
    fx.update(0.2); // past the 0.15 s flash
    expect(mat.emissiveIntensity).toBe(0);
    expect(mat.opacity).toBeCloseTo(0.35);
  });
  it('leaves opacity alone when never dimmed', () => {
    const { fx, mat } = setup();
    mat.opacity = 0.5;
    fx.update(0.016);
    expect(mat.opacity).toBe(0.5);
  });
});

describe('Fx dash', () => {
  const look = { id: 'afterimage' as const, spacing: 1, max: 3, life: 0.3, opacity: 0.5, color: '#3fd2ff', scale: 1, shrink: 0.25, body: true, stretch: 1.5 };
  function run() {
    const scene = new THREE.Scene();
    const sprites = recorder();
    const ribbons: { name: string; length: number; yaw: number }[] = [];
    const fx = new Fx(scene, { particles: sprites, afterimage: () => look, ribbon: (name, _at, length, yaw) => void ribbons.push({ name, length, yaw }) });
    const { view, ch } = body();
    scene.add(view);
    fx.bind(ch, view);
    fx.play('dash', ch, { duration: 0.18, radius: 3.4 });
    return { scene, view, fx, sprites, ribbons };
  }
  it('kicks up dust where it starts, along the way the body went, with a speed ribbon the length of the dash', () => {
    const { view, fx, sprites, ribbons } = run();
    fx.update(0.01);
    expect(sprites.calls).toEqual([]); // not moved yet: no direction
    view.position.x = 0.5;
    fx.update(0.01);
    expect(sprites.calls.map((c) => c.recipe)).toEqual(['dash_start']);
    expect(sprites.calls[0]!.opts!.dir!.x).toBeLessThan(0); // thrown back
    expect(ribbons).toEqual([{ name: 'dash', length: 3.4, yaw: Math.PI / 2 }]);
  });
  it('leaves stretched copies of the body, never the body itself, and a puff where it ends; everything is cleaned up', () => {
    const { scene, view, fx, sprites } = run();
    const before = scene.children.length;
    for (let i = 1; i <= 6; i++) {
      view.position.x = i * 0.6;
      fx.update(0.03);
    }
    const ghosts = scene.children.filter((c) => c !== view);
    expect(ghosts.length).toBeGreaterThanOrEqual(2);
    expect(ghosts.length).toBeLessThanOrEqual(look.max);
    expect(ghosts[0]!.scale.z).toBeGreaterThan(1);
    expect(view.scale.x).toBe(1);
    expect(sprites.calls.map((c) => c.recipe)).toContain('dash_end');
    fx.update(1);
    expect(scene.children).toEqual([view]);
    expect(before).toBe(1);
  });
});

describe('Fx afterimage (dash ghosts)', () => {
  const look = { id: 'afterimage' as const, spacing: 1, max: 3, life: 0.3, opacity: 0.5, color: '#3fd2ff', scale: 1, shrink: 0.25 };
  it('drops a ghost every `spacing` metres (capped at `max`), never touches the body, and cleans up', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene, { afterimage: () => look });
    const { view, ch } = body();
    scene.add(view);
    fx.bind(ch, view);
    fx.play('afterimage', ch, { duration: 0.18 });
    for (let i = 0; i < 9; i++) {
      view.position.x += 0.6;
      fx.update(0.02);
    }
    expect(scene.children.length).toBe(1 + 3);
    const mat = ((view.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial);
    expect(mat.opacity).toBe(1); // the body's own material is untouched
    fx.update(0.5);
    expect(scene.children.length).toBe(1);
  });
  it('is a no-op without a tuning', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene);
    const { view, ch } = body();
    fx.bind(ch, view);
    fx.play('afterimage', ch, { duration: 0.18 });
    fx.update(0.3);
    expect(scene.children.length).toBe(0);
  });
});

describe('Fx on a GLB body', () => {
  beforeEach(() => {
    const g2d = new Proxy({}, { get: () => () => {}, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
  });
  afterEach(() => vi.unstubAllGlobals());
  // a textured body: white material, so the data colour (view.userData.color) is what splats and gibs use
  function glbBody() {
    const { view, ch } = body();
    view.userData.color = '#b65cff';
    return { view, ch, mat: (view.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial };
  }
  it('the hit flash tints and restores the textured material', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, ch, mat } = glbBody();
    fx.bind(ch, view);
    fx.hit(ch, { amount: 10, dir: { x: 1, z: 0 }, onPlayer: true, quiet: false });
    fx.update(0.02);
    expect(mat.emissiveIntensity).toBeGreaterThan(0.3);
    expect(mat.color.g).toBeLessThan(0.9); // pulled toward the flash colour from white
    fx.update(0.5);
    expect(mat.emissiveIntensity).toBe(0);
    expect(mat.color.getHexString()).toBe('ffffff');
  });
  it('gibs take the data colour, not the white of the texture', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene);
    const { view, ch } = glbBody();
    scene.add(view);
    fx.bind(ch, view);
    const before = new Set(scene.children);
    fx.play('gibs', ch, {});
    const chunks = scene.children.filter((o) => !before.has(o) && o instanceof THREE.Mesh && (o.material as THREE.MeshStandardMaterial).flatShading);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()).toBe('b65cff');
  });
});

describe('Fx sprites', () => {
  // the floating damage number draws on a canvas, which the node test env doesn't have
  beforeEach(() => {
    const g2d = new Proxy({}, { get: () => () => {}, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
  });
  afterEach(() => vi.unstubAllGlobals());
  const setup = () => {
    const scene = new THREE.Scene();
    const sprites = recorder();
    const fx = new Fx(scene, { particles: sprites });
    const b = body();
    scene.add(b.view);
    fx.bind(b.ch, b.view);
    return { fx, sprites, b };
  };
  const recipes = (s: ReturnType<typeof recorder>) => s.calls.map((c) => c.recipe);

  it('a hit on a germ throws the hit recipe along the blow, a big one the big recipe, the player the hurt one', () => {
    const { fx, sprites, b } = setup();
    fx.hit(b.ch, { amount: 5, dir: { x: 1, z: 0 }, onPlayer: false, quiet: false });
    expect(recipes(sprites)).toEqual(['hit']);
    expect(sprites.calls[0]!.opts!.dir).toEqual({ x: 1, z: 0 });
    fx.hit(b.ch, { amount: 40, dir: { x: 1, z: 0 }, onPlayer: false, quiet: false });
    expect(recipes(sprites)).toEqual(['hit', 'hit_big']);
    fx.hit(b.ch, { amount: 5, dir: { x: 1, z: 0 }, onPlayer: true, quiet: false });
    expect(recipes(sprites)).toEqual(['hit', 'hit_big', 'hurt']);
  });

  it('impact weight: damage picks light / heavy / finisher from data, a named weight wins, and a boss gets its own recipe', () => {
    const scene = new THREE.Scene();
    const sprites = recorder();
    const fx = new Fx(scene, { particles: sprites, impact: () => impact });
    const b = body();
    scene.add(b.view);
    fx.bind(b.ch, b.view);
    const dir = { x: 1, z: 0 };
    for (const amount of [impact.heavyAt - 1, impact.heavyAt, impact.finisherAt]) fx.hit(b.ch, { amount, dir, onPlayer: false, quiet: false });
    fx.hit(b.ch, { amount: 5, dir, onPlayer: false, quiet: false, weight: 'boss' });
    expect(recipes(sprites)).toEqual([impact.tiers.light.recipe, impact.tiers.heavy.recipe, impact.tiers.finisher.recipe, impact.tiers.boss.recipe]);
    expect(new Set(recipes(sprites)).size).toBe(4);
  });

  it('gibs, pop, dust, charge-full and pickup each ask for their recipe', () => {
    const { fx, sprites, b } = setup();
    fx.play('gibs', b.ch, {});
    fx.play('pop', b.ch, { duration: 0.1 });
    fx.play('dust_puff', b.ch, {});
    fx.chargeFullPop(b.ch);
    fx.pickup({ x: 0, y: 0, z: 0 });
    expect(recipes(sprites)).toEqual(['kill', 'pop', 'dust', 'charge_full', 'pickup']);
  });

  it('the adapt burst is one burst plus a shockwave per ring, staggered', () => {
    const { fx, sprites, b } = setup();
    fx.adaptBurst(b.ch, '#ff00ff', { count: 3, stagger: 0.1, duration: 0.5, from: 1, to: 6, opacity: 0.8, flash: 0 });
    expect(recipes(sprites)).toEqual(['adapt', 'shockwave', 'shockwave', 'shockwave']);
    expect(sprites.calls.slice(1).map((c) => c.opts!.delay)).toEqual([0, 0.1, 0.2]);
    expect(sprites.calls[0]!.opts!.color).toBe('#ff00ff');
  });

  it('a dash starts with a burst and sheds wisps behind as the body travels', () => {
    const { fx, sprites, b } = setup();
    fx.play('streak', b.ch, { duration: 0.2 });
    expect(recipes(sprites)).toEqual(['dash']);
    b.view.position.x += 1;
    fx.update(0.05);
    expect(recipes(sprites)).toEqual(['dash', 'dash_trail']);
    expect(sprites.calls[1]!.opts!.dir!.x).toBeLessThan(0); // flies back the way it came
  });

  it('without particles those effects draw nothing and do not throw', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene);
    const b = body();
    scene.add(b.view);
    fx.bind(b.ch, b.view);
    expect(() => {
      fx.hit(b.ch, { amount: 5, dir: { x: 1, z: 0 }, onPlayer: false, quiet: false });
      fx.play('gibs', b.ch, {});
      fx.pickup({ x: 0, y: 0, z: 0 });
    }).not.toThrow();
  });
});
