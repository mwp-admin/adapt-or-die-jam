import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { loadContent, SkillAction } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';
import type { CueRule } from '../../core/content/schema';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT as FIXTURES, DT, makeBody } from '../testkit';
import { stepCharacter } from './HitstopComponent';
import { HealthComponent } from './HealthComponent';
import { CombatWorld, type FeelSink } from './CombatWorld';
import { resolveCue, weightFor } from './cues';
import { inShape } from './geometry';

const DATA = loadContent({ ...readDataDir('src/core/fixtures'), ...readDataDir('data') }).content!;
const F = { x: 0, y: 1 }; // facing +Z
const at = (x: number, z: number) => ({ x, z });

describe('one shape language: the hitbox', () => {
  it('rect is a lane along the facing', () => {
    const lane = { kind: 'rect', length: 3, width: 1 } as const;
    expect(inShape(lane, at(0, 0), F, at(0, 2.5), 0.4)).toBe(true);
    expect(inShape(lane, at(0, 0), F, at(1.0, 2), 0.4)).toBe(false); // beside it, clear of the body
    expect(inShape(lane, at(0, 0), F, at(0.7, 2), 0.1)).toBe(false);
    expect(inShape(lane, at(0, 0), F, at(0.55, 2), 0.1)).toBe(true);
    expect(inShape(lane, at(0, 0), F, at(0, 3.6), 0.4)).toBe(false); // past the tip
    expect(inShape(lane, at(0, 0), F, at(0, -1), 0.4)).toBe(false); // behind
  });
  it('circle and ring ignore the facing; ring has a hole', () => {
    expect(inShape({ kind: 'circle', radius: 2 }, at(0, 0), F, at(0, -2), 0.3)).toBe(true);
    const ring = { kind: 'ring', inner: 2, outer: 3 } as const;
    expect(inShape(ring, at(0, 0), F, at(0, 0.5), 0.3)).toBe(false);
    expect(inShape(ring, at(0, 0), F, at(-2.5, 0), 0.3)).toBe(true);
  });
});

describe('cue map', () => {
  const rules: CueRule[] = [
    { event: 'hit', weight: 'light', shake: 0.1, sfx: 'hit' },
    { event: 'hit', tags: ['player'], weight: 'light', shake: 0.2 },
    { event: 'hit', tags: ['player', 'projectile'], sfx: '' },
    { event: 'land', tags: ['slam'], vfx: 'shockwave' },
  ];
  it('the most specific rule wins per channel; the rest fill in', () => {
    expect(resolveCue(rules, { event: 'hit', tags: ['player', 'sword'], weight: 'light' })).toEqual({ shake: 0.2, sfx: 'hit' });
    expect(resolveCue(rules, { event: 'hit', tags: ['player', 'projectile'], weight: 'light' })).toEqual({ shake: 0.2, sfx: '' });
  });
  it('matches event, weight and every tag', () => {
    expect(resolveCue(rules, { event: 'hit', tags: [], weight: 'heavy' })).toEqual({});
    expect(resolveCue(rules, { event: 'land', tags: ['slam', 'x'], weight: 'heavy' })).toEqual({ vfx: 'shockwave' });
    expect(resolveCue(rules, { event: 'swing', tags: ['slam'], weight: 'light' })).toEqual({});
  });
  it('a skill names its weight, else damage picks it', () => {
    const look = { heavyAt: 22, finisherAt: 40 };
    expect(weightFor('finisher', 1, look)).toBe('finisher');
    expect(weightFor(undefined, 25, look)).toBe('heavy');
    expect(weightFor(undefined, 50, look)).toBe('finisher');
    expect(weightFor(undefined, 5, look)).toBe('light');
    expect(weightFor('nonsense', 5, look)).toBe('light');
  });
  it('cues.json only names sounds and looks that exist', () => {
    const sfx = Object.keys((DATA.tuning.sfx as { presets?: object; samples?: object }).presets ?? {});
    expect(DATA.tuning.cues.rules.length).toBeGreaterThan(0);
    for (const r of DATA.tuning.cues.rules) if (r.sfx && sfx.length) expect(sfx, r.sfx).toContain(r.sfx);
  });
});

/** A fight with the real data and a recording feel sink. */
function fight(germs: [number, number][]) {
  const log: { vfx: { name: string; info: Record<string, unknown> }[]; shakes: number[]; sfx: string[] } = { vfx: [], shakes: [], sfx: [] };
  const feel: FeelSink = {
    shake: (a) => log.shakes.push(a),
    vfx: (name, _at, info) => log.vfx.push({ name, info }),
    fx: () => {},
    sfx: (n) => log.sfx.push(n),
  };
  const world = new PhysicsWorld();
  const fx = { combat: new CombatWorld(feel), shakes: log.shakes, vfx: [], fx: [], sfx: [] };
  fx.combat.cues = DATA.tuning.cues;
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const coccus = FIXTURES.characters.get('coccus')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), coccus, fx));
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
  return { p, targets, cast, run, log };
}
const hp = (t: { ch: { get: typeof makeBody extends never ? never : (c: typeof HealthComponent) => HealthComponent } }) => t.ch.get(HealthComponent).hp;

describe('heavy slam is a real slam', () => {
  it('rises off the floor, smashes down, and only then hits (ground AOE at the landing)', () => {
    const f = fight([[0, 2.5]]);
    f.cast('heavy_slam');
    let peak = 0;
    let hitAt = -1;
    let t = 0;
    f.run(1, () => {
      t += DT;
      peak = Math.max(peak, f.p.ch.get(RigidbodyComponent).position.y);
      if (hitAt < 0 && hp(f.targets[0]! as never) < 30) hitAt = t;
    });
    expect(peak).toBeGreaterThan(0.8); // hopped
    expect(hitAt).toBeGreaterThan(0.3); // not on the windup frame: after the rise and fall
    expect(f.p.ch.get(RigidbodyComponent).position.y).toBeCloseTo(0, 1); // back on the floor
    // the cue map made the ground AOE: a circle at the skill's radius, heavy, with the slam's shake and sound
    const land = f.log.vfx.find((v) => v.name === 'shockwave')!;
    expect(land.info).toMatchObject({ shape: 'circle', radius: 3.2, weight: 'heavy' });
    expect(f.log.shakes).toContain(0.35);
    expect(f.log.sfx).toContain('slam');
  });
  it('the shockwave still hits all around and nothing outside the circle', () => {
    const f = fight([[0, 2.5], [0, -2.5], [6, 0]]);
    f.cast('heavy_slam');
    f.run(1);
    expect(f.targets.map((t) => hp(t as never))).toEqual([2, 2, 30]);
  });
});

describe('spear thrust is a line', () => {
  it('hits a germ straight ahead, misses one off to the side that an arc would have caught', () => {
    const f = fight([[0, 2.6], [1.6, 1.6]]);
    f.cast('spear_thrust_1');
    f.run(0.5);
    expect(hp(f.targets[0]! as never)).toBeLessThan(30);
    expect(hp(f.targets[1]! as never)).toBe(30);
    const thrust = f.log.vfx.find((v) => v.name === 'thrust')!;
    expect(thrust.info).toMatchObject({ shape: 'rect', length: 3.4, width: 1.4, weight: 'light' });
  });
});

describe('weapon hits are cued by weight', () => {
  it('a sword light hit and the finisher differ in shake, with no onHit lists left in the weapons', () => {
    const light = fight([[0, 1.5]]);
    light.cast('sword_1');
    light.run(0.4);
    const fin = fight([[0, 1.5]]);
    fin.cast('sword_3');
    fin.run(0.6);
    expect(Math.max(...fin.log.shakes)).toBeGreaterThan(Math.max(...light.log.shakes));
    expect(light.log.sfx).toContain('hit');
    expect(fin.log.sfx).toContain('hit_heavy');
    for (const id of ['sword_1', 'sword_3', 'sword_spin', 'spear_thrust_1', 'spear_lunge', 'spear_charge_thrust', 'heavy_slam', 'heavy_slam_charged']) {
      expect(JSON.stringify(DATA.skills.get(id)), id).not.toContain('onHit');
    }
  });
});
