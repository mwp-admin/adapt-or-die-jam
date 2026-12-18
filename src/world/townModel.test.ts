import { describe, expect, it } from 'vitest';
import layout from '../scenes/town.layout.json';
import { nearestInteractable } from '../scenes/interactables';
import { buildTownModel, clampLevel } from './townModel';
import { StaticLevels } from './levels';

describe('town model', () => {
  const model = buildTownModel();

  it('a building blocks what its look shows: a ruin only its broken walls, a built one its whole body; the Tree always', () => {
    const built = buildTownModel(layout, () => 2);
    for (const b of layout.buildings) {
      const whole = (m: typeof model) => m.boxes.some((c) => c.x === b.x && c.z === b.z && c.hx === b.w / 2 && c.hz === b.d / 2) || m.circles.some((c) => c.x === b.x && c.z === b.z);
      expect(whole(built) || b.shape === 'capsule', b.id).toBe(true);
      expect(whole(model), `${b.id} ruin`).toBe(false); // the empty plot can be walked onto
    }
    expect(model.circles.some((c) => c.x === layout.tree.x && c.r === layout.tree.radius)).toBe(true);
  });

  it('most of a plot is walkable until the building is built (nothing invisible blocks an empty lot)', () => {
    for (const b of layout.buildings) {
      const free = (m: typeof model) => {
        let n = 0;
        let all = 0;
        for (let x = b.x - b.w / 2 + 0.5; x < b.x + b.w / 2; x += 1) {
          for (let z = b.z - b.d / 2 + 0.5; z < b.z + b.d / 2; z += 1) {
            all++;
            const blocked =
              m.boxes.some((c) => Math.abs(x - c.x) < c.hx + 0.45 && Math.abs(z - c.z) < c.hz + 0.45) ||
              m.circles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.45);
            if (!blocked) n++;
          }
        }
        return n / all;
      };
      expect(free(buildTownModel(layout, () => 0)), `${b.id} L0`).toBeGreaterThan(0.3);
      expect(free(buildTownModel(layout, () => 2)), `${b.id} L2`).toBeLessThan(0.15);
    }
  });

  it('has an interaction spot for the Tree, the NPC and each of the 5 plots', () => {
    const ids = model.spots.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['tree', 'npc', ...layout.buildings.map((b) => b.id)]));
  });

  it('picks the closest interactable in reach, else nothing', () => {
    const forge = layout.buildings.find((b) => b.id === 'armory')!;
    expect(nearestInteractable(model.spots.map((s) => ({ ...s, onInteract: () => {} })), forge.door.x, forge.door.z)?.id).toBe('armory');
    expect(nearestInteractable(model.spots.map((s) => ({ ...s, onInteract: () => {} })), layout.playerStart.x, layout.playerStart.z)).toBeNull();
  });

  it('keeps every door outside its own collider so it can be reached', () => {
    for (const b of layout.buildings) {
      const inside = Math.abs(b.door.x - b.x) < b.w / 2 - 0.01 && Math.abs(b.door.z - b.z) < b.d / 2 - 0.01;
      expect(inside, b.id).toBe(false);
    }
  });
});

describe('levels', () => {
  it('clamps to 0..3 and tolerates junk', () => {
    expect(clampLevel(-2)).toBe(0);
    expect(clampLevel(9)).toBe(3);
    expect(clampLevel(1.9)).toBe(1);
    expect(clampLevel(Number.NaN)).toBe(0);
  });

  it('StaticLevels reports changes', () => {
    const l = new StaticLevels({ tree: 1 });
    let n = 0;
    const off = l.onChange(() => n++);
    l.set('armory', 2);
    expect(l.levelOf('armory')).toBe(2);
    expect(l.levelOf('adaptation_lab')).toBe(0);
    off();
    l.set('armory', 3);
    expect(n).toBe(1);
  });
});

describe('town adapter', () => {
  it('follows rex\'s Town: upgrading a building changes its level and fires onChange', async () => {
    const { loadMeta, Town } = await import('../meta');
    const { metaFiles } = await import('../meta/dataFiles');
    const { townLevels } = await import('./levels');
    const { meta } = loadMeta(metaFiles);
    const town = new Town(meta!);
    town.debugGive(1000);
    const src = townLevels(town);
    let n = 0;
    src.onChange(() => n++);
    const before = src.levelOf('armory');
    town.upgradeBuilding('armory');
    expect(src.levelOf('armory')).toBe(before + 1);
    expect(n).toBeGreaterThan(0);
  });
});
