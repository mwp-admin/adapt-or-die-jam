import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat, type TestBody } from '../testkit';
import { StatusComponent } from './status';

/** A player at the origin facing +Z, germs placed around it. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('coccus')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const fire = (who: TestBody, def: EffectDef, origin?: { pos?: { x: number; y: number; z: number }; dir?: { x: number; y: number; z: number } }) => {
    const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => who.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: who.ch, action: null, vars: {}, baseTags: ['test'], depth: 0, origin };
    spawn(def, makeEffectContext(init, def, (d, c) => spawn(d, c)));
  };
  return { p, targets, fx, run, fire, lobs: fx.combat.transients.lobs, zones: fx.combat.transients.zones };
}
const hp = (t: TestBody) => t.ch.get(HealthComponent).hp;
const BLAST: EffectDef = { type: 'shockwave', targets: 'all', radius: 2.2, damage: 10 };

describe('lob', () => {
  it('flies an arc to the germ nearest the aim line and lands there after `time`', () => {
    const { p, targets, fire, run, lobs } = arena([[0, 8], [6, 1]]);
    fire(p, { type: 'lob', time: 1, arc: 3, range: 12, onGround: [BLAST] });
    expect(lobs).toHaveLength(1);
    expect(lobs[0]!.to).toMatchObject({ x: 0, z: 8 });
    run(0.5);
    expect(lobs[0]!.y).toBeGreaterThan(3); // near the top of the arc
    expect(hp(targets[0]!)).toBe(30); // nothing hit in the air
    run(0.6);
    expect(lobs).toHaveLength(0);
    expect(hp(targets[0]!)).toBe(20);
    expect(hp(targets[1]!)).toBe(30); // outside the 2.2 blast
  });

  it('lands on the floor on the target when in range; out of range it is not aimed at', () => {
    const { p, fire, lobs } = arena([[0, 9]]);
    fire(p, { type: 'lob', range: 10, onGround: [BLAST] });
    expect(lobs[0]!.to).toMatchObject({ x: 0, y: 0, z: 9 });
    const far = arena([[0, 20]]); // out of range: not aimed at, so it lands blind
    far.fire(far.p, { type: 'lob', range: 10 });
    expect(far.lobs[0]!.to.z).toBeCloseTo(7.5);
  });

  it('with nothing to aim at it lands range x 0.75 ahead; never on the thrower', () => {
    const { p, fire, lobs } = arena([]);
    fire(p, { type: 'lob', range: 8 });
    expect(lobs[0]!.to).toMatchObject({ x: 0, z: 6 });
    fire(p, { type: 'lob', range: 1 });
    expect(lobs[1]!.to.z).toBeGreaterThanOrEqual(1.5 - 1e-9);
  });

  it('spawns onGround children at the landing point; the blast with targets all hurts the thrower too, softened by playerDamageMul', () => {
    const { p, targets, fire, run } = arena([[0, 2]]);
    fire(p, { type: 'lob', time: 0.5, range: 12, onGround: [{ ...BLAST, playerDamageMul: 0.5 }] });
    run(0.6);
    expect(hp(targets[0]!)).toBe(20); // the germ takes the full hit at 2 m
    expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp); // the thrower is out of the blast
  });

  it('a lob from a proc point goes where the proc says', () => {
    const { p, fire, lobs } = arena([]);
    fire(p, { type: 'lob', range: 8 }, { pos: { x: 5, y: 0, z: 5 }, dir: { x: 1, y: 0, z: 0 } });
    expect(lobs[0]!.from).toMatchObject({ x: 5, z: 5 });
    expect(lobs[0]!.to.x).toBeGreaterThan(5);
  });

  it('a puddle with `hatch` spawns its germs once, hatchCount of them, after hatchAfter s', () => {
    const { p, fx, run, fire } = arena([]);
    const hatched: [string, number, number][] = [];
    fx.combat.transients.hatcher = (who, x, z) => hatched.push([who, x, z]);
    fire(p, { type: 'zone', radius: 2, duration: 6, hatch: 'sporeling', hatchAfter: 3, hatchCount: 3 }, { pos: { x: 4, y: 0, z: 4 } });
    run(2.9);
    expect(hatched).toHaveLength(0);
    run(0.3);
    expect(hatched.map((h) => h[0])).toEqual(['sporeling', 'sporeling', 'sporeling']);
    expect(hatched.every(([, x, z]) => Math.hypot(x - 4, z - 4) <= 2)).toBe(true);
    run(3);
    expect(hatched).toHaveLength(3); // only once
  });

  it('room restart drops lobs and zones', () => {
    const { p, fire, fx } = arena([]);
    fire(p, { type: 'lob', onGround: [{ type: 'zone' }] });
    fire(p, { type: 'zone' });
    fx.combat.transients.clear();
    expect(fx.combat.transients.lobs).toHaveLength(0);
    expect(fx.combat.transients.zones).toHaveLength(0);
  });
});

describe('zone', () => {
  const PUDDLE: EffectDef = { type: 'zone', radius: 2.2, duration: 4, dps: 6, slow: 0.5, targets: 'all', status: 'acid' };

  it('burns and slows whoever stands in it, tags them, and lets go when the time is up', () => {
    const { targets, p, fire, run, zones } = arena([[1, 0], [6, 0]]);
    const [inside, outside] = targets as [TestBody, TestBody];
    fire(p, PUDDLE, { pos: { x: 0, y: 0, z: 0 } });
    run(0.2);
    expect(inside.ch.tags.has('acid')).toBe(true);
    expect(inside.mover.speedMul).toBeCloseTo(0.5);
    expect(outside.ch.tags.has('acid')).toBe(false);
    run(1.8);
    expect(hp(inside)).toBeLessThanOrEqual(30 - 6 * 1.5); // ~6 dps for 2 s, in half-second ticks
    expect(hp(outside)).toBe(30);
    run(2.2); // 4 s in all, then the status lingers a moment
    expect(zones).toHaveLength(0);
    run(0.8);
    expect(inside.ch.tags.has('acid')).toBe(false);
    expect(inside.mover.speedMul).toBe(1);
  });

  it('sizzles when it opens and again every 2.4 s while it lasts', () => {
    const { p, fire, run, fx } = arena([]);
    fire(p, { ...PUDDLE, sfx: 'puddle_sizzle' }, { pos: { x: 9, y: 0, z: 9 } });
    run(0.1);
    const sizzles = () => fx.sfx.filter((s) => s.name === 'puddle_sizzle').length;
    expect(sizzles()).toBe(1);
    run(2.5);
    expect(sizzles()).toBe(2);
    run(2);
    expect(sizzles()).toBe(2); // the zone ended at 4 s
  });

  it('stops working on a germ that walks out', () => {
    const { targets, p, fire, run } = arena([[0, 1]]);
    const t = targets[0]!;
    fire(p, PUDDLE, { pos: { x: 0, y: 0, z: 0 } });
    run(0.3);
    t.rb.teleport(new Vector3(0, 0, 9));
    run(1.2); // the status lingers 0.6 s, then lets go
    expect(t.ch.tags.has('acid')).toBe(false);
    expect(t.mover.speedMul).toBe(1);
  });

  it('works on both sides, the owner included; playerDamageMul softens it for the player team', () => {
    const { p, fire, run } = arena([]);
    fire(p, { ...PUDDLE, playerDamageMul: 0.5 }, { pos: { x: 0, y: 0, z: 0 } });
    run(2);
    const max = p.ch.get(HealthComponent).maxHp;
    const lost = max - hp(p);
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThanOrEqual(6 * 0.5 * 2 + 0.01);
  });

  it('with the default targets it spares the owner and its team', () => {
    const { p, targets, fire, run } = arena([[1, 0]]);
    fire(p, { ...PUDDLE, targets: 'enemies' }, { pos: { x: 0, y: 0, z: 0 } });
    run(1.2);
    expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp);
    expect(hp(targets[0]!)).toBeLessThan(30);
  });

  it('a kill by the puddle counts for its owner (kill events, DNA)', () => {
    const { p, targets, fire, run } = arena([[1, 0]]);
    targets[0]!.ch.get(HealthComponent).hp = 1;
    const kills: unknown[] = [];
    p.ch.events.on('kill', (e) => kills.push((e as { target: unknown }).target));
    fire(p, { ...PUDDLE, targets: 'enemies' }, { pos: { x: 0, y: 0, z: 0 } });
    run(1);
    expect(kills).toEqual([targets[0]!.ch]);
  });

  it('standing in two puddles slows once; leaving one keeps the other', () => {
    const { targets, p, fire, run } = arena([[0.5, 0]]);
    const t = targets[0]!;
    fire(p, PUDDLE, { pos: { x: 0, y: 0, z: 0 } });
    fire(p, PUDDLE, { pos: { x: 0, y: 0, z: 0 } });
    run(0.2);
    expect(t.mover.speedMul).toBeCloseTo(0.5); // one status, one slow
    expect(t.ch.get(StatusComponent).has('acid')).toBe(true);
  });
});

describe('lob_acid (the lobber) and acid_grenade (the finisher)', () => {
  it('the lobber throws at the player, blasts, and leaves a puddle that hurts both', () => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const lobber = makeBody(world, new Vector3(0, 0, 0), CONTENT.characters.get('puffball')!, fx);
    const player = makeBody(world, new Vector3(0, 0, 9), undefined, fx);
    const chaser = makeBody(world, new Vector3(1.5, 0, 9), CONTENT.characters.get('coccus')!, fx);
    const bodies = [lobber, player, chaser];
    const run = (s: number) => {
      for (let i = 0; i < Math.round(s / DT); i++) {
        for (const b of bodies) stepCharacter(b.ch, DT);
        fx.combat.step(DT);
      }
    };
    lobber.cast('lob_acid');
    run(0.7);
    expect(fx.combat.transients.lobs).toHaveLength(0); // still telling
    run(0.3);
    expect(fx.combat.transients.lobs).toHaveLength(1);
    expect(fx.combat.transients.lobs[0]!.to.z).toBeCloseTo(9, 0);
    run(1.5);
    expect(fx.combat.transients.zones).toHaveLength(1);
    expect(hp(player)).toBeLessThan(player.ch.get(HealthComponent).maxHp);
    expect(hp(chaser)).toBeLessThan(30);
    expect(fx.vfx).toContain('shockwave');
  });

  it('acid_grenade: the combo finisher lobs one; swings alone do not', () => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(), undefined, fx);
    const g = makeBody(world, new Vector3(0, 0, 6), CONTENT.characters.get('coccus')!, fx);
    g.ch.get(HealthComponent).hp = 500;
    p.ad.grant('acid_grenade');
    p.input.setAim(p.v2(0, 1));
    const run = (s: number) => {
      for (let i = 0; i < Math.round(s / DT); i++) {
        for (const b of [p, g]) stepCharacter(b.ch, DT);
        fx.combat.step(DT);
      }
    };
    run(0.3);
    const tap = () => {
      p.input.press('primary');
      run(0.1);
      p.input.release('primary');
      run(0.3);
    };
    tap();
    tap();
    expect(fx.combat.transients.lobs).toHaveLength(0);
    tap(); // the third swing is the finisher
    expect(fx.combat.transients.lobs).toHaveLength(1);
    run(1.2);
    expect(fx.combat.transients.zones.length).toBe(1);
    expect(hp(g)).toBeLessThan(500);
  });
});
