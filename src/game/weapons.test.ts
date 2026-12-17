import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Character, loadContent, SkillAction } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { HealthComponent } from './combat/HealthComponent';
import { RigidbodyComponent } from './RigidbodyComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { CONTENT as FIXTURES, DT, makeBody, makeCombat, makeRegistry } from './testkit';

const loaded = loadContent({ ...readDataDir('src/core/fixtures'), ...readDataDir('data') });
const DATA = loaded.content!;

function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = FIXTURES.characters.get('coccus')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const all = [p, ...targets];
  const cast = (id: string) => p.ac.tryStart(new SkillAction(DATA.skills.get(id)!, p.ch, { registry: p.registry }));
  const run = (s: number, each?: () => void) => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      each?.();
      fx.combat.step(DT);
      for (const b of all) stepCharacter(b.ch, DT);
    }
  };
  run(0.1);
  return { p, targets, fx, cast, run };
}
const hp = (t: { ch: Character }) => t.ch.get(HealthComponent).hp;

describe('weapon data', () => {
  it('loads with no errors', () => expect(loaded.errors).toEqual([]));
  it('every skill a weapon points to exists', () => {
    const files = readDataDir('data') as Record<string, { combo?: string[]; hold?: string }>;
    for (const [path, w] of Object.entries(files)) {
      if (!path.includes('meta/weapons/')) continue;
      for (const id of [...(w.combo ?? []), ...(w.hold ? [w.hold] : [])]) expect(DATA.skills.has(id), `${path}: ${id}`).toBe(true);
    }
  });
});

describe('sword', () => {
  it('sword_1 hits in front, misses behind', () => {
    const a = arena([[0, 1.5], [0, -1.5]]);
    a.cast('sword_1');
    a.run(0.3);
    expect(a.targets.map(hp)).toEqual([16, 30]);
  });
  it('sword_3 finisher one-shots a chaser', () => {
    const a = arena([[0, 1.5]]);
    a.cast('sword_3');
    a.run(0.5);
    expect(hp(a.targets[0]!)).toBe(0);
  });
  it('sword_spin hits all around', () => {
    const a = arena([[0, 2], [0, -2], [2, 0]]);
    a.cast('sword_spin');
    a.run(0.5);
    expect(a.targets.every((t) => hp(t) < 30)).toBe(true);
  });
});

describe('spear', () => {
  it('thrust reaches 3.4 m in a narrow cone that a sword would miss', () => {
    const a = arena([[0, 3.0], [1.9, 1.5]]);
    a.cast('spear_thrust_1');
    a.run(0.3);
    expect(hp(a.targets[0]!)).toBe(18);
    expect(hp(a.targets[1]!)).toBe(30);
  });
  it('lunge closes the gap to a germ 5 m away and hits it', () => {
    const a = arena([[0, 5]]);
    a.cast('spear_lunge');
    a.run(0.6);
    expect(hp(a.targets[0]!)).toBeLessThan(30);
  });
  it('charge thrust hits harder the longer it is held', () => {
    const dmg = (hold: number) => {
      const a = arena([[0, 3]]);
      a.cast('spear_charge_thrust');
      a.run(hold);
      (a.p.ac.current as SkillAction).signal('release');
      a.run(0.5);
      return 30 - hp(a.targets[0]!);
    };
    const tap = dmg(0.3);
    const full = dmg(1.2);
    expect(tap).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(tap);
  });
  it('releasing before the minimum charge cancels the thrust', () => {
    const a = arena([[0, 2]]);
    a.cast('spear_charge_thrust');
    a.run(0.05);
    (a.p.ac.current as SkillAction).signal('release');
    a.run(0.5);
    expect(hp(a.targets[0]!)).toBe(30);
  });
});

describe('bow', () => {
  it('bow_shot fires an arrow that hits a germ down range', () => {
    const a = arena([[0, 10]]);
    a.cast('bow_shot');
    a.run(1);
    expect(hp(a.targets[0]!)).toBeLessThan(30);
  });
  it('a full draw out-ranges and out-damages a tap shot', () => {
    const dmg = (hold: number, z: number) => {
      const a = arena([[0, z]]);
      a.cast('bow_charged_arrow');
      a.run(hold);
      (a.p.ac.current as SkillAction).signal('release');
      a.run(1.5);
      return 30 - hp(a.targets[0]!);
    };
    const quick = dmg(0.3, 12);
    const full = dmg(1, 12);
    expect(full).toBeGreaterThan(quick);
    expect(dmg(1, 24)).toBeGreaterThan(0); // beyond bow_shot's 16 m
  });
});

describe('secondaries', () => {
  it('heavy_slam hits all around and out-damages a sword swing', () => {
    const a = arena([[0, 2.5], [0, -2.5], [8, 0]]);
    a.cast('heavy_slam');
    a.run(0.6);
    expect(hp(a.targets[0]!)).toBeLessThanOrEqual(2);
    expect(hp(a.targets[1]!)).toBeLessThanOrEqual(2);
    expect(hp(a.targets[2]!)).toBe(30);
  });
  it('heavy_slam_charged grows with the charge and is cancelled by a quick release', () => {
    const dmg = (hold: number) => {
      const a = arena([[0, 3.5]]);
      a.targets[0]!.ch.get(HealthComponent).maxHp = 500;
      a.targets[0]!.ch.get(HealthComponent).hp = 500;
      a.cast('heavy_slam_charged');
      a.run(hold);
      (a.p.ac.current as SkillAction).signal('release');
      a.run(0.6);
      return 500 - hp(a.targets[0]!);
    };
    expect(dmg(0.1)).toBe(0);
    expect(dmg(1.2)).toBeGreaterThan(dmg(0.5));
    expect(dmg(0.5)).toBeGreaterThan(0);
  });
  it('harpoon drags the germ it hits toward the owner', () => {
    const a = arena([[0, 8]]);
    const z0 = a.targets[0]!.ch.get(RigidbodyComponent).position.z;
    a.cast('harpoon');
    a.run(0.8);
    const z1 = a.targets[0]!.ch.get(RigidbodyComponent).position.z;
    expect(hp(a.targets[0]!)).toBe(20);
    expect(z0 - z1).toBeGreaterThan(3);
    expect(z1).toBeGreaterThan(1); // never pulled through the owner
  });
  it('harpoon cannot pull a germ with poise', () => {
    const a = arena([[0, 8]]);
    a.targets[0]!.ch.get(HealthComponent).poise = 99;
    a.cast('harpoon');
    a.run(0.8);
    expect(a.targets[0]!.ch.get(RigidbodyComponent).position.z).toBeGreaterThan(7.9);
  });
  it('volley fires a 5-arrow fan', () => {
    const a = arena([[0, 8], [4, 8], [-4, 8]]);
    a.cast('volley');
    a.run(1);
    expect(a.targets.filter((t) => hp(t) < 30).length).toBeGreaterThanOrEqual(2);
    const wide = arena([[0, 8]]);
    wide.cast('volley_wide');
    wide.run(0.4);
    (wide.p.ac.current as SkillAction).signal('release');
    wide.run(1);
    expect(hp(wide.targets[0]!)).toBeLessThan(30);
  });
});

describe('specials', () => {
  it('engulf swallows a weakened germ: it dies, the owner heals, and the kill carries the engulf tag', () => {
    const a = arena([[0, 1.8]]);
    const h = a.targets[0]!.ch.get(HealthComponent);
    h.hp = 5;
    const me = a.p.ch.get(HealthComponent);
    me.hp = 50;
    const tags: string[][] = [];
    a.p.ch.events.on('kill', (e) => tags.push([...(e as { tags: readonly string[] }).tags]));
    a.cast('engulf');
    a.run(0.5);
    expect(h.alive).toBe(false);
    expect(me.hp).toBe(65);
    expect(tags[0]).toContain('engulf');
  });
  it('engulf does nothing to a healthy germ or one with poise', () => {
    const a = arena([[0, 1.8], [0.5, 1.8]]);
    a.targets[1]!.ch.get(HealthComponent).hp = 5;
    a.targets[1]!.ch.get(HealthComponent).poise = 9;
    a.cast('engulf');
    a.run(0.5);
    expect(a.targets.map(hp)).toEqual([30, 5]);
  });
  it('cytokine_burst damages everything near and sets it burning', () => {
    const a = arena([[0, 4], [-4, 0], [12, 0]]);
    a.cast('cytokine_burst');
    a.run(0.8);
    expect(a.targets[0]!.ch.tags.has('burning')).toBe(true);
    expect(a.targets[1]!.ch.tags.has('burning')).toBe(true);
    expect(hp(a.targets[0]!)).toBeLessThan(30);
    expect(hp(a.targets[2]!)).toBe(30);
  });
});
