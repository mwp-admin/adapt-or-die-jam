import { describe, expect, it } from 'vitest';
import { loadWorld } from '../rooms/loader';
import { worldFiles } from '../rooms/dataFiles';
import { chamberAt, generateLevel, type LevelSpec } from './generate';
import { validateLevel } from './validate';
import { buildWalls, inRect } from './walls';

const W = loadWorld(worldFiles).world!;
const SPEC: LevelSpec = { chambers: [3, 5], branches: [1, 2] };
const BIOMES = ['lungs', 'gut', 'marrow'];

describe('generateLevel', () => {
  it('is the same level for the same seed', () => {
    const a = generateLevel(W, 'lungs', SPEC, undefined, 42);
    const b = generateLevel(W, 'lungs', SPEC, undefined, 42);
    expect(b).toEqual(a);
    expect(generateLevel(W, 'lungs', SPEC, undefined, 43).chambers.map((c) => c.cell)).not.toEqual(a.chambers.map((c) => c.cell));
  });

  it('makes a winding path start → boss with the asked chambers and branches, never going south', () => {
    for (const biome of BIOMES) {
      for (let seed = 1; seed <= 60; seed++) {
        const lv = generateLevel(W, biome, SPEC, undefined, seed);
        const path = lv.chambers.filter((c) => c.onPath);
        const side = lv.chambers.filter((c) => !c.onPath);
        expect(path.length).toBeGreaterThanOrEqual(SPEC.chambers[0] + 1);
        expect(path.length).toBeLessThanOrEqual(SPEC.chambers[1] + 1);
        expect(side.length).toBeLessThanOrEqual(SPEC.branches[1]);
        expect(path[0]!.kind).toBe('start');
        expect(path.at(-1)!.kind).toBe('boss');
        expect(lv.chambers.filter((c) => c.kind === 'boss')).toHaveLength(1);
        for (let i = 1; i < path.length; i++) expect(path[i]!.cell.gz).toBeLessThanOrEqual(path[i - 1]!.cell.gz);
        // one corridor per link: path links + branches
        expect(lv.corridors).toHaveLength(path.length - 1 + side.length);
        expect(lv.chambers[0]!.cx).toBe(0);
        expect(lv.chambers[0]!.cz).toBe(0);
      }
    }
  });

  it('every level is playable: spawns, slots, nodes, boss and exit pad all reachable (no retries needed)', () => {
    for (const biome of BIOMES) {
      for (let seed = 1; seed <= 120; seed++) {
        const lv = generateLevel(W, biome, SPEC, ['air_gust', 'alveoli_pillar', 'acid_pool', 'mucus_floor', 'bone_spike', 'pillar_lanes'], seed);
        expect(validateLevel(lv)).toEqual([]);
        expect(lv.seed, `${biome} seed ${seed} needed a retry`).toBe(seed);
      }
    }
  });

  it('keeps everything inside floor space and unique ids', () => {
    const lv = generateLevel(W, 'gut', SPEC, undefined, 7);
    for (const s of lv.slots) expect(lv.floors.some((f) => inRect(f, s.x, s.z))).toBe(true);
    for (const n of lv.nodes) expect(lv.floors.some((f) => inRect(f, n.x, n.z))).toBe(true);
    for (const c of lv.chests) expect(lv.floors.some((f) => inRect(f, c.x, c.z))).toBe(true);
    const ids = [...lv.hazards.map((h) => h.id), ...lv.chests.map((c) => c.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(chamberAt(lv, lv.bossSpawn.x, lv.bossSpawn.z)?.kind).toBe('boss');
    expect(chamberAt(lv, lv.playerSpawn.x, lv.playerSpawn.z)?.kind).toBe('start');
    expect(lv.slots.some((s) => chamberAt(lv, s.x, s.z)?.kind === 'start')).toBe(false); // no pack at the entrance
  });

  it('the boss chamber has one gate in its corridor and an exit pad on its far wall', () => {
    const lv = generateLevel(W, 'lungs', SPEC, undefined, 5);
    const boss = lv.chambers.find((c) => c.kind === 'boss')!;
    const into = lv.corridors.filter((c) => c.to === 'boss');
    expect(into).toHaveLength(1);
    expect(inRect(into[0]!.rect, lv.gate.x, lv.gate.z)).toBe(true);
    expect(lv.exitPad.z).toBeLessThan(boss.cz);
    expect(inRect(lv.sealRect, lv.bossSpawn.x, lv.bossSpawn.z)).toBe(true);
    expect(inRect(lv.sealRect, lv.gate.x, lv.gate.z)).toBe(false);
  });

  it('throws on an unknown biome', () => {
    expect(() => generateLevel(W, 'nope', SPEC, undefined, 1)).toThrow(/unknown biome/);
  });
});

describe('buildWalls', () => {
  const room = { x0: -10, x1: 10, z0: -5, z1: 5 };
  it('closes a lone room with four walls, the south one low', () => {
    const w = buildWalls([room], 1, 3, 0.9);
    expect(w).toHaveLength(4);
    expect(w.find((x) => x.side === 'south')!.height).toBe(0.9);
    expect(w.find((x) => x.side === 'north')!.height).toBe(3);
  });
  it('leaves a gap where a corridor joins', () => {
    const corridor = { x0: 10, x1: 20, z0: -2, z1: 2 };
    const other = { x0: 20, x1: 40, z0: -5, z1: 5 };
    const w = buildWalls([room, corridor, other], 1, 3, 0.9);
    const east = w.filter((x) => x.box.x > 10 && x.box.x < 11 && x.side === 'east');
    expect(east).toHaveLength(2); // above and below the mouth
    // nothing stands in the mouth
    expect(w.some((x) => x.box.x > 10.01 && x.box.x < 19.99 && Math.abs(x.box.z) < 1.9 && x.side !== 'north' && x.side !== 'south')).toBe(false);
    // the corridor's own side walls run its length
    expect(w.filter((x) => x.side === 'north' && Math.abs(x.box.z - -2.5) < 0.01)).toHaveLength(1);
  });
});
