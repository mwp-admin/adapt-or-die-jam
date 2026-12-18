import { describe, expect, it } from 'vitest';
import { loadWorld } from '../world/rooms/loader';
import { worldFiles } from '../world/rooms/dataFiles';
import { generateLevel } from '../world/level';
import type { PackSpec } from '../game/encounter/packs';
import { floorOk, placePacks } from './levelPacks';

const W = loadWorld(worldFiles).world!;
const spec = (index: number): PackSpec => ({ index, section: 0, families: [], germs: ['coccus'], cost: 1 });

describe('placePacks', () => {
  const level = generateLevel(W, 'lungs', { chambers: [3, 4], branches: [1, 2], packs: 6 }, undefined, 9);
  const specs = Array.from({ length: 7 }, (_, i) => spec(i));

  it('puts packs in combat and branch chambers only, on free floor, path first', () => {
    const placed = placePacks(level, specs, () => 0.5);
    expect(placed).toHaveLength(7);
    const ok = floorOk(level, 0.3);
    for (const p of placed) {
      const slot = level.slots.find((s) => s.x === p.at.x && s.z === p.at.z)!;
      expect(slot, 'centre is a slot').toBeDefined();
      expect(['combat', 'branch']).toContain(level.chambers.find((c) => c.id === slot.chamber)!.kind);
      expect(ok(p.at.x, p.at.z)).toBe(true);
    }
    // the first packs go to the path chambers in order of section
    const order = placed.slice(0, 3).map((p) => level.slots.find((s) => s.x === p.at.x && s.z === p.at.z)!.section);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('is deterministic for a seed and empty without homes', () => {
    expect(placePacks(level, specs, () => 0.2)).toEqual(placePacks(level, specs, () => 0.2));
    expect(placePacks({ ...level, chambers: level.chambers.filter((c) => c.kind === 'start' || c.kind === 'boss') }, specs, () => 0.2)).toEqual([]);
  });
});
