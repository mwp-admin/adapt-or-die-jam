// @vitest-environment jsdom
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { spawnGerm } from '../game/ai';
import { RunRenderer } from '../game/render/RunRenderer';
import { loadMeta } from '../meta';
import { metaFiles } from '../meta/dataFiles';
import { RunSim } from './RunSim';

// jsdom has no 2D canvas; the particle atlas fallback only needs something that accepts drawing calls.
const gradient = { addColorStop: () => {} };
const ctx2d = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => gradient : () => {}), set: () => true });
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx2d as never);

const meta = loadMeta(metaFiles).meta!;
const DT = 1 / 60;

function setup(weapon = 'sword') {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const look = new RunRenderer(scene, { lowfx: true });
  const sim = new RunSim(
    new Group(),
    { camera: () => camera, mouse: () => ({ x: 0, y: 0 }), element: document.createElement('canvas') },
    { x: 0, z: 0 },
    undefined,
    meta.weapons.get(weapon)!,
    look,
  );
  return { scene, sim, look };
}

describe('RunRenderer in a RunSim', () => {
  it('gives the player and each germ a body, a shadow, and removes them when they leave the world', () => {
    const { sim, look, scene } = setup();
    const { store, registry, combat } = sim.game;
    sim.render(1, DT);
    expect(look.count).toBe(1);
    const before = scene.children.length;
    const germ = spawnGerm(store.content.characters.get('chaser')!, store, registry, sim.world, new Vector3(5, 0, 5), combat);
    sim.render(1, DT);
    expect(look.count).toBe(2);
    expect(look.viewOf(germ.ch)!.position.x).toBeCloseTo(5);
    expect(scene.children.length).toBeGreaterThan(before);
    sim.removeCharacter(germ.ch);
    sim.render(1, DT);
    expect(look.count).toBe(1);
    expect(look.viewOf(germ.ch)).toBeUndefined();
  });

  it('draws bodies between ticks and animates without throwing for every germ', () => {
    const { sim, look } = setup();
    const { store, registry, combat } = sim.game;
    for (const id of ['chaser', 'spitter', 'bloater', 'brute', 'lobber', 'gut_worm', 'marrow_colossus', 'spore_queen']) {
      spawnGerm(store.content.characters.get(id)!, store, registry, sim.world, new Vector3(3, 0, 3), combat);
    }
    for (let i = 0; i < 30; i++) {
      sim.step(DT);
      sim.render(0.5, DT);
    }
    expect(look.count).toBe(9);
  });

  it('combat-world shake lands on the camera offset', () => {
    const { sim } = setup();
    const { store, registry, combat } = sim.game;
    spawnGerm(store.content.characters.get('chaser')!, store, registry, sim.world, new Vector3(2, 0, 0), combat);
    combat.feel.shake(1);
    sim.render(1, DT);
    expect(sim.shakeOffset!.length()).toBeGreaterThan(0);
  });

  it('starts with the weapon in hand and equip swaps the live slots', () => {
    const { sim } = setup('sword');
    const def = (sim as unknown as { playerDef: { slots: Record<string, { tap: string[] } | undefined> } }).playerDef;
    expect(def.slots.primary!.tap[0]).toMatch(/^sword/);
    sim.equip(meta.weapons.get('spear')!);
    expect(def.slots.primary!.tap[0]).toMatch(/^spear/);
    expect(def.slots.secondary!.tap[0]).toBe('harpoon');
    expect(def.slots.special).toBeUndefined();
    sim.setSpecial('engulf');
    expect(def.slots.special!.tap[0]).toBe('engulf');
    sim.equip(meta.weapons.get('bow')!);
    expect(def.slots.special!.tap[0]).toBe('engulf');
    expect(def.slots.secondary!.tap[0]).toBe('volley');
  });

  it('the shared player file is not rewritten by a loadout', () => {
    const { sim } = setup('spear');
    const slots = sim.game.store.content.characters.get('player')?.slots;
    expect(slots?.primary?.tap?.[0]).toMatch(/^sword/);
  });
});
