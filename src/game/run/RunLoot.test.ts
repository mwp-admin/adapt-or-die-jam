import { describe, expect, it } from 'vitest';
import { RunLoot } from './RunLoot';

const tune = { magnetRadius: 4, magnetSpeed: 10, pickupRadius: 0.5 };
const at = { x: 0, y: 0, z: 0 };
const sum = (l: RunLoot) => {
  const t: Record<string, number> = {};
  for (const d of l.drops) for (const [r, n] of Object.entries(d.loot)) t[r] = (t[r] ?? 0) + n;
  return t;
};

describe('RunLoot', () => {
  it('a room drops its share over its kills, and the clear releases what no kill earned', () => {
    const l = new RunLoot({ oxygen: 12, iron: 3 }, 3, () => 0); // rng 0: every unit lands in slice 0
    l.startRoom(4);
    l.kill({ x: 5, y: 0, z: 0 });
    expect(l.drops).toHaveLength(1);
    expect(l.drops[0]!.loot).toEqual({ oxygen: 4, iron: 1 });
    l.clear(at);
    expect(l.drops).toHaveLength(1); // the other 3 slices were empty
    expect(l.vacuum).toBe(true);
  });

  it('the whole budget comes out over the run, whatever the kill counts (a remainder goes to the last room)', () => {
    const budget = { oxygen: 11, iron: 2 };
    const l = new RunLoot(budget, 3);
    for (const kills of [5, 0, 7]) {
      l.startRoom(kills);
      for (let i = 0; i < kills - 1; i++) l.kill(at); // one planned germ never dies (despawned)
      l.clear(at);
    }
    expect(sum(l)).toEqual(budget);
  });

  it('kills past the plan drop nothing', () => {
    const l = new RunLoot({ oxygen: 6 }, 1, () => 0);
    l.startRoom(1);
    l.kill(at);
    l.kill(at);
    expect(l.drops).toHaveLength(1);
  });

  it('a room with no planned kills pays everything at the clear', () => {
    const l = new RunLoot({ oxygen: 4 }, 1);
    l.startRoom(0);
    l.clear({ x: 2, y: 0, z: 2 });
    expect(sum(l)).toEqual({ oxygen: 4 });
  });

  it('drops magnet inside the radius, are collected at pickupRadius and add up in the haul', () => {
    const l = new RunLoot({ oxygen: 2 }, 1, () => 0);
    l.startRoom(1);
    l.kill({ x: 3, y: -0.3, z: 0 });
    expect(l.step(0.05, at, tune)).toEqual({}); // 3 m away: pulled 0.5 m
    expect(l.drops[0]!.x).toBeCloseTo(2.5);
    let got = {};
    for (let i = 0; i < 20 && !Object.keys(got).length; i++) got = l.step(0.05, at, tune);
    expect(got).toEqual({ oxygen: 2 });
    expect(l.haul).toEqual({ oxygen: 2 });
    expect(l.drops).toHaveLength(0);
  });

  it('outside the radius a drop stays, until the room is cleared: then it flies in from anywhere', () => {
    const l = new RunLoot({ iron: 1 }, 1, () => 0);
    l.startRoom(1);
    l.kill({ x: 20, y: -0.3, z: 0 });
    l.step(0.1, at, tune);
    expect(l.drops[0]!.x).toBe(20);
    l.clear(at);
    l.step(0.1, at, tune);
    expect(l.drops[0]!.x).toBeCloseTo(19);
  });

  it('main() names the biggest resource of a drop', () => {
    expect(RunLoot.main({ ...at, loot: { iron: 1, oxygen: 3 } })).toBe('oxygen');
  });
});
