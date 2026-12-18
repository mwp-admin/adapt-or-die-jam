import type { LevelDef } from '../world/level';

/** One germ of a pack, placed at generation. */
export interface PackSpawn {
  who: string;
  x: number;
  z: number;
  chamber: string;
}

/**
 * Stand-in for vex's `planPacks`: 3 germs in the first chambers up to 6 near the boss, picked from the incursion's germ list,
 * on the chamber's free slots. Branches get a small guard. Pure and seeded by `rand`; replace with the real plan when it lands.
 */
export function stubPacks(level: LevelDef, germs: readonly string[], rand: () => number): PackSpawn[] {
  const out: PackSpawn[] = [];
  if (!germs.length) return out;
  for (const c of level.chambers) {
    if (c.kind === 'start' || c.kind === 'boss') continue;
    const slots = level.slots.filter((s) => s.chamber === c.id);
    const want = c.kind === 'branch' ? 3 : 3 + Math.round(c.section * 3);
    const order = slots.map((s, i) => ({ s, k: rand(), i })).sort((a, b) => a.k - b.k).slice(0, Math.min(want, slots.length));
    // two families per chamber: the first picks fill from two germ ids chosen for this chamber
    const a = germs[Math.floor(rand() * germs.length)]!;
    const b = germs[Math.floor(rand() * germs.length)]!;
    order.forEach(({ s }, i) => out.push({ who: i % 2 === 0 ? a : b, x: s.x, z: s.z, chamber: c.id }));
  }
  return out;
}
