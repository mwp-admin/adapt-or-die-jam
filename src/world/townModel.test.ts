import { describe, expect, it } from 'vitest';
import layout from '../scenes/town.layout.json';
import { nearestInteractable } from '../scenes/interactables';
import { buildTownModel, clampLevel } from './townModel';
import { StaticLevels } from './levels';

describe('town model', () => {
  const model = buildTownModel();

  it('has a collider for every building and the Tree', () => {
    for (const b of layout.buildings) {
      expect(model.boxes.some((c) => c.x === b.x && c.z === b.z && c.hx === b.w / 2 && c.hz === b.d / 2)).toBe(true);
    }
    expect(model.circles.some((c) => c.x === layout.tree.x && c.r === layout.tree.radius)).toBe(true);
  });

  it('has an interaction spot for the Tree, the NPC and each of the 5 plots', () => {
    const ids = model.spots.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['tree', 'npc', ...layout.buildings.map((b) => b.id)]));
  });

  it('picks the closest interactable in reach, else nothing', () => {
    const forge = layout.buildings.find((b) => b.id === 'bone_forge')!;
    expect(nearestInteractable(model.spots.map((s) => ({ ...s, onInteract: () => {} })), forge.door.x, forge.door.z)?.id).toBe('bone_forge');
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
    l.set('bone_forge', 2);
    expect(l.levelOf('bone_forge')).toBe(2);
    expect(l.levelOf('gene_lab')).toBe(0);
    off();
    l.set('bone_forge', 3);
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
    const before = src.levelOf('bone_forge');
    town.upgradeBuilding('bone_forge');
    expect(src.levelOf('bone_forge')).toBe(before + 1);
    expect(n).toBeGreaterThan(0);
  });
});
