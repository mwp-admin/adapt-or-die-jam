import { beforeEach, describe, expect, it } from 'vitest';
import { loadContent, type EncounterDef } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';
import { EncounterRunner, hpMulFor, scaledCount, type EncounterCmd } from './EncounterRunner';

const def: EncounterDef & { rooms: NonNullable<EncounterDef['rooms']> } = {
  id: 'test', threat: 1, boss: 'spore_queen', hpMulPerDifficulty: 0.5, countMulPerDifficulty: 0.5,
  rooms: [{ waves: [{ delay: 1, spawn: { coccus: 2 } }, { delay: 2, spawn: { capsid: 1, toxin_bloater: 1 } }] }],
};
const points = [{ x: -10, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 10 }, { x: 1, z: 1 }];
const player = { x: 0, z: 0 };
const plan = (room: number | 'boss') => (room === 'boss' ? room : def.rooms[room]!.waves);
const make = (room: number | 'boss' = 0, difficulty = 1, tell = 0.8, d = def) => new EncounterRunner(d, plan(room), { points, minDist: 7, tell, difficulty, rng: () => 0 });

/** Steps in 0.1 s ticks. Spawned germs count as alive until `kill()`; `held` keeps that many alive regardless. */
function play(r: EncounterRunner, seconds: number, got: { t: number; c: EncounterCmd }[] = [], t0 = 0) {
  for (let t = 0; t < seconds; t += 0.1) {
    for (const c of r.update(0.1, living, player)) {
      got.push({ t: t0 + t, c });
      if (c.kind === 'spawn') living++;
    }
  }
  return got;
}
let living = 0;
const kill = () => (living = 0);
beforeEach(kill);

describe('EncounterRunner', () => {
  it('telegraphs each germ, spawns it `tell` s later, 7 m+ from the player', () => {
    const r = make();
    const got = play(r, 3);
    const tele = got.filter((g) => g.c.kind === 'telegraph');
    const spawn = got.filter((g) => g.c.kind === 'spawn');
    expect(tele).toHaveLength(2);
    expect(spawn).toHaveLength(2);
    expect(spawn[0]!.t - tele[0]!.t).toBeGreaterThanOrEqual(0.75);
    expect(spawn[0]!.t - tele[0]!.t).toBeLessThan(1);
    for (const g of got) expect(Math.hypot((g.c as { x: number }).x, (g.c as { z: number }).z)).toBeGreaterThanOrEqual(7);
    expect(tele[0]!.t).toBeGreaterThanOrEqual(0.9); // first wave `delay` 1 s after the room starts
  });

  it('spreads one wave over different points when it can', () => {
    const got = play(make(0, 1, 0.8), 1.5);
    const at = got.filter((g) => g.c.kind === 'telegraph').map((g) => `${(g.c as { x: number }).x},${(g.c as { z: number }).z}`);
    expect(new Set(at).size).toBe(2);
  });

  it('falls back to the farthest point when none is far enough', () => {
    const r = new EncounterRunner(def, plan(0), { points: [{ x: 1, z: 0 }, { x: 3, z: 0 }], minDist: 7, tell: 0, difficulty: 1, rng: () => 0 });
    const got = play(r, 1.2);
    expect(got.find((g) => g.c.kind === 'spawn')!.c).toMatchObject({ x: 3, z: 0 });
  });

  it('starts the next wave only after the previous is dead, `delay` later, then clears', () => {
    const r = make();
    const got: { t: number; c: EncounterCmd }[] = [];
    const count = (k: string) => got.filter((g) => g.c.kind === k).length;
    play(r, 2.0, got, 0); // wave 1 spawned and alive
    expect(count('spawn')).toBe(2);
    play(r, 5, got, 1.5); // still alive: nothing new
    expect(count('spawn')).toBe(2);
    expect(r.wavesLeft).toBe(1);
    kill();
    play(r, 1.5, got, 6.5); // wave 2's delay (2 s) has not passed
    expect(count('telegraph')).toBe(2);
    play(r, 1.0, got, 8);
    expect(count('telegraph')).toBe(4);
    expect(r.cleared).toBe(false);
    play(r, 1.5, got, 9); // wave 2 spawns and lives
    expect(r.wavesLeft).toBe(0);
    expect(r.cleared).toBe(false);
    kill();
    play(r, 0.1, got, 10.5);
    expect(r.cleared).toBe(true);
    expect(got.filter((g) => g.c.kind === 'spawn').map((g) => (g.c as { who: string }).who).sort()).toEqual(['capsid', 'coccus', 'coccus', 'toxin_bloater']);
  });

  it('does not count as cleared while germs are still telegraphing', () => {
    const r = make(0, 1, 5);
    play(r, 1.2); // wave 1 telegraphing, nothing alive yet
    expect(r.cleared).toBe(false);
  });

  it('scales count and HP with difficulty', () => {
    expect(scaledCount(def, 4, 1)).toBe(4);
    expect(scaledCount(def, 4, 3)).toBe(8);
    expect(scaledCount(def, 1, 1.2)).toBe(1);
    expect(hpMulFor(def, 3)).toBe(2);
    const got = play(make(0, 3, 0), 1.5);
    const spawns = got.filter((g) => g.c.kind === 'spawn');
    expect(spawns).toHaveLength(4); // 2 chasers x2
    expect(spawns[0]!.c).toMatchObject({ hpMul: 2 });
  });

  it('boss room spawns the boss alone, flagged, and clears when it dies', () => {
    const r = make('boss');
    const got = play(r, 3);
    expect(got.filter((g) => g.c.kind === 'spawn')).toHaveLength(1);
    expect(r.cleared).toBe(false); // the boss lives
    kill();
    play(r, 0.1);
    expect(got.find((g) => g.c.kind === 'spawn')!.c).toMatchObject({ who: 'spore_queen', boss: true });
    expect(r.cleared).toBe(true);
  });

  it('rejects a room with no spawn points and a room with no waves', () => {
    expect(() => new EncounterRunner(def, plan(0), { points: [], minDist: 7, tell: 1, difficulty: 1 })).toThrow(/no spawn points/);
    expect(() => new EncounterRunner(def, [], { points, minDist: 7, tell: 1, difficulty: 1 })).toThrow(/no waves/);
  });
});

describe('data/encounters', () => {
  it('lungs loads and an unknown germ in a wave is an error', () => {
    const files = { ...readDataDir('src/core/fixtures'), ...readDataDir('data') };
    expect(loadContent(files).errors).toEqual([]);
    const bad = { id: 'lungs', boss: 'spore_queen', rooms: [{ waves: [{ delay: 1, spawn: { nope: 2 } }] }] };
    const text = loadContent({ ...files, 'data/encounters/lungs.json': bad }).errors.map((e) => `${e.file} ${e.path}: ${e.message}`).join('\n');
    expect(text).toContain('encounters/lungs.json rooms[0].waves[0].spawn.nope: unknown character "nope"');
  });
});
