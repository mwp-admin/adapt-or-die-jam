import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { arena, DATA, germ } from '../game/ai/aitestkit';
import { spawnGerm } from '../game/ai/spawnGerm';
import { HealthComponent } from '../game/combat/HealthComponent';
import { RunEncounter, type EncounterScene } from './RunEncounter';

function setup(incursion = 'lungs') {
  const a = arena();
  const layer = new Group();
  const scene: EncounterScene = {
    spawnGerm: (id, x, z) => spawnGerm(germ(id), a.store, a.registry, a.world, new Vector3(x, 0, z), a.fx.combat).ch,
    despawn: (ch) => a.fx.combat.remove(ch),
    playerState: () => ({ x: 0, z: 0 }),
  };
  const enc = new RunEncounter(scene, layer, a.store, incursion, 1, undefined, () => 0);
  const tick = (s: number) => a.run(s, () => enc.update(1 / 60));
  const room = { enemySpawns: [{ x: -10, z: 0 }, { x: 10, z: 0 }], isBoss: false, index: 0 };
  const killAll = () => { for (const c of a.fx.combat.characters) if (c !== a.player.ch) c.get(HealthComponent).damage(1e6, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] }); };
  return { a, layer, enc, tick, room, killAll };
}

describe('RunEncounter', () => {
  it('has the encounter files of every incursion', () => {
    for (const id of ['lungs', 'gut', 'marrow']) expect(setup(id).enc.has).toBe(true);
    expect(DATA.encounters.size).toBeGreaterThanOrEqual(3);
  });

  it('shows ground markers during the tell, then germs, then clears the markers', () => {
    const s = setup();
    s.enc.start(s.room);
    s.tick(1.5);
    expect(s.layer.children.length).toBeGreaterThan(0);
    expect(s.enc.alive()).toBeGreaterThan(0);
    s.tick(1.5);
    expect(s.layer.children).toHaveLength(0);
    expect(s.a.fx.combat.characters.size).toBeGreaterThan(1);
  });

  it('opens the room (alive 0) once every wave is dead, and end() removes the leftovers', () => {
    const s = setup();
    s.enc.start(s.room);
    for (let i = 0; i < 20 && s.enc.alive() > 0; i++) { s.tick(3); s.killAll(); }
    expect(s.enc.alive()).toBe(0);
    s.enc.start(s.room);
    s.tick(3);
    s.enc.end();
    expect([...s.a.fx.combat.characters].filter((c) => c.get(HealthComponent).alive)).toEqual([s.a.player.ch]);
    expect(s.layer.children).toHaveLength(0);
  });
});
