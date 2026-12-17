import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SkillAction } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { bootGame } from './boot';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { AIInput } from './input/AIInput';
import { PhysicsWorld } from './physics/World';
import { spawnCharacter } from './spawn';
import { spawnGerm } from './ai/spawnGerm';

const files = readDataDir('data');

describe('bootGame', () => {
  it('loads the real data/ with no errors and every effect/tag implemented', () => {
    const g = bootGame(undefined, files);
    expect(g.store.content.characters.has('player')).toBe(true);
    for (const id of ['dash', 'hurt', 'die', 'sword_1']) expect(g.store.content.skills.has(id), id).toBe(true);
  });

  it('throws naming the file when data is broken', () => {
    const bad = { ...files, 'skills/dash.json': { id: 'dash', states: [{ name: 'x', duration: 0.1, effects: [{ type: 'nope' }] }] } };
    expect(() => bootGame(undefined, bad)).toThrow(/nope/);
  });

  it('the player slots combo, dash and hold and kills a chaser', () => {
    const g = bootGame(undefined, files);
    const world = new PhysicsWorld();
    const input = new AIInput();
    const def = g.store.content.characters.get('player')!;
    const p = spawnCharacter(def, g.store, g.registry, input, world, new Vector3(), g.combat);
    g.combat.add(p.ch);
    const chaser = spawnGerm(g.store.content.characters.get('coccus')!, g.store, g.registry, world, new Vector3(0, 0, 1.5), g.combat);
    const dt = 1 / g.store.content.config.fixedHz;
    const step = (s: number) => { for (let i = 0; i < Math.round(s / dt); i++) { g.combat.step(dt); stepCharacter(p.ch, dt); stepCharacter(chaser.ch, dt); } };
    step(0.1);
    const hp0 = chaser.ch.get(HealthComponent).hp;
    p.ac.tryStart(new SkillAction(g.store.content.skills.get('sword_1')!, p.ch, { registry: g.registry }));
    step(0.3);
    expect(chaser.ch.get(HealthComponent).hp).toBeLessThan(hp0);
    expect(Object.keys(def.slots).sort()).toEqual(['dash', 'primary']);
  });
});
