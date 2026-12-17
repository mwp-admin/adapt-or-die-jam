import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { arena, DATA, germ } from '../ai/aitestkit';
import { spawnGerm } from '../ai/spawnGerm';
import { HealthComponent } from '../combat/HealthComponent';
import type { EncounterDef } from '../../core';
import { RoomEncounter, type EncounterHost } from './RoomEncounter';

const points = [{ x: -10, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 10 }];

/** Hand-authored rooms (the format still works): 6 coccus, then 7 coccus + 1 capsid. */
const AUTHORED: EncounterDef = {
  id: 'authored', threat: 1, boss: 'colony_colossus', hpMulPerDifficulty: 0.25, countMulPerDifficulty: 0.25,
  rooms: [{ waves: [{ delay: 1, spawn: { coccus: 6 } }, { delay: 1.5, spawn: { coccus: 7, capsid: 1 } }] }],
};

function setup(incursion: 'lungs' | 'gut' | 'marrow' | EncounterDef = AUTHORED, difficulty = 1, extra: { threat?: number; boss?: string } = {}) {
  const a = arena();
  const spawned: string[] = [];
  const telegraphs: string[] = [];
  const host: EncounterHost = {
    spawn: (c) => {
      spawned.push(c.who);
      const b = spawnGerm(germ(c.who), a.store, a.registry, a.world, new Vector3(c.x, 0, c.z), a.fx.combat);
      return b.ch;
    },
    telegraph: (c) => telegraphs.push(c.who),
    despawn: (ch) => a.fx.combat.remove(ch),
    player: () => ({ x: 0, z: 0 }),
  };
  const def = typeof incursion === 'string' ? DATA.encounters.get(incursion)! : incursion;
  const enc = new RoomEncounter(host, { def, chars: DATA.characters, tune: DATA.tuning.encounter, minDist: 7, tell: 0.8, difficulty, rng: () => 0, ...extra });
  const tick = (seconds: number, each?: () => void) => a.run(seconds, () => { enc.update(1 / 60); each?.(); });
  const killAll = () => { for (const c of a.fx.combat.characters) if (c !== a.player.ch) c.get(HealthComponent).damage(1e6, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] }); };
  return { a, enc, spawned, telegraphs, tick, killAll };
}

describe('RoomEncounter', () => {
  it('reports how many germs the room will spawn in all (the run splits its loot over them); a boss room plans none', () => {
    const s = setup();
    s.enc.start({ enemySpawns: points, isBoss: false, index: 0 });
    expect(s.enc.planned).toBe(6 + 8);
    s.enc.start({ enemySpawns: points, bossSpawn: { x: 0, z: 5 }, isBoss: true, index: 2 });
    expect(s.enc.planned).toBe(0);
  });

  it('holds the room shut through the telegraph and between waves, opens when the last germ dies', () => {
    const s = setup();
    s.enc.start({ enemySpawns: points, isBoss: false, index: 0 });
    expect(s.enc.alive()).toBeGreaterThan(0); // nothing spawned yet, but the room is not clear
    s.tick(1.5);
    expect(s.telegraphs.length).toBe(6);
    expect(s.spawned).toHaveLength(0); // still telegraphing
    s.tick(1);
    expect(s.spawned).toEqual(Array(6).fill('coccus'));
    s.killAll();
    s.tick(0.1);
    expect(s.enc.alive()).toBeGreaterThan(0); // wave 2 still to come
    s.tick(4);
    expect(s.spawned).toHaveLength(14); // 6 chasers, then 7 + 1 spitter
    s.killAll();
    s.tick(0.2);
    expect(s.enc.alive()).toBe(0);
  });

  it('boss room spawns the boss alone at bossSpawn', () => {
    const s = setup('gut');
    s.enc.start({ enemySpawns: points, bossSpawn: { x: 0, z: -12 }, isBoss: true, index: 3 });
    s.tick(3);
    expect(s.spawned).toEqual(['gut_worm']);
    expect(s.enc.alive()).toBe(1);
  });

  it('an encounter without authored rooms rolls them: two families, only germs of the threat\'s tiers', () => {
    const s = setup('lungs', 1);
    s.enc.start({ enemySpawns: points, isBoss: false, index: 0 });
    expect(s.enc.rolledFamilies).toHaveLength(2);
    s.tick(4);
    expect(s.spawned.length).toBeGreaterThan(2);
    for (const who of s.spawned) {
      expect(germ(who).tier, who).toBeLessThanOrEqual(1);
      expect(s.enc.rolledFamilies).toContain(germ(who).family);
    }
  });

  it('the run can override the boss (rolled per visit)', () => {
    const s = setup('lungs', 1, { boss: 'gut_worm' });
    s.enc.start({ enemySpawns: points, bossSpawn: { x: 0, z: -12 }, isBoss: true, index: 3 });
    s.tick(3);
    expect(s.spawned).toEqual(['gut_worm']);
  });

  it('a room with no spawn points opens at once instead of soft-locking', () => {
    const s = setup();
    s.enc.start({ enemySpawns: [], isBoss: false, index: 0 });
    expect(s.enc.alive()).toBe(0);
  });

  it('ending the room removes its living germs; a later room reuses the last encounter room', () => {
    const s = setup();
    s.enc.start({ enemySpawns: points, isBoss: false, index: 0 });
    s.tick(3);
    s.enc.end();
    expect([...s.a.fx.combat.characters].filter((c) => c !== s.a.player.ch)).toHaveLength(0);
    s.enc.start({ enemySpawns: points, isBoss: false, index: 9 });
    s.tick(3);
    expect(s.spawned.length).toBeGreaterThan(3);
  });

  it('difficulty scales germ count and HP', () => {
    const s = setup(AUTHORED, 3);
    s.enc.start({ enemySpawns: points, isBoss: false, index: 0 });
    s.tick(3);
    expect(s.spawned.length).toBeGreaterThan(3);
    const base = germ('coccus').stats.maxHp!;
    const hp = [...s.a.fx.combat.characters].filter((c) => c !== s.a.player.ch).map((c) => c.get(HealthComponent).maxHp);
    expect(Math.min(...hp)).toBeGreaterThan(base * 0.99);
    expect(hp.some((h) => h > base)).toBe(true);
  });

  it('forces the finale germ into the last wave of the room before the boss, whatever its tier, and nowhere else', () => {
    const def = DATA.encounters.get('lungs')!;
    expect(def.finale?.germ).toBe('bacillus');
    expect(DATA.characters.get('bacillus')!.tier).toBeGreaterThan(def.threat);
    const s = setup('lungs');
    s.enc.start({ enemySpawns: points, isBoss: false, index: 0, total: 4 });
    const early = s.enc.planned;
    s.enc.start({ enemySpawns: points, isBoss: false, index: 1, total: 4 });
    s.enc.start({ enemySpawns: points, isBoss: false, index: 2, total: 4 });
    s.tick(60, () => s.killAll());
    expect(s.spawned.filter((w) => w === 'bacillus')).toHaveLength(1);
    expect(early).toBeGreaterThan(0);
    // a run without `total` (sandbox) never gets it
    const t = setup('lungs');
    t.enc.start({ enemySpawns: points, isBoss: false, index: 2 });
    t.tick(60, () => t.killAll());
    expect(t.spawned).not.toContain('bacillus');
  });
});
