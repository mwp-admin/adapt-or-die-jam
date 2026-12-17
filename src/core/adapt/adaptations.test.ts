import { describe, expect, it } from 'vitest';
import { ActionController } from '../actions';
import { Character, Component } from '../character';
import { ContentStore, loadContent } from '../content/loader';
import { readDataDir } from '../content/readDataDir';
import type { EffectContext, Vec3 } from '../effects';
import { num } from '../expr';
import { Registry } from '../registry';
import { SkillAction } from '../skill';
import { SlotController, type InputSource } from '../slots';
import { Adaptations, type WorldQueries } from './adaptations';

const files = readDataDir('src/core/fixtures');
const DT = 1 / 60;
const AIM: Vec3 = { x: 0, y: 0, z: 1 };

interface Spawned {
  type: string;
  tags: string[];
  depth: number;
  count?: number;
  chain?: number;
  damage?: number;
  radius?: number;
  pos?: Vec3;
  dir?: Vec3;
  who: Character;
}

class NoInput extends Component implements InputSource {
  down = () => false;
  held = () => false;
  up = () => false;
}

function world(positions: Map<Character, Vec3>, enemies: () => { ch: Character; pos: Vec3 }[] = () => []): WorldQueries {
  return {
    position: (c) => positions.get(c) ?? { x: 0, y: 0, z: 0 },
    aim: () => AIM,
    facing: () => AIM,
    nearestEnemy: (_c, from, exclude) => {
      const list = enemies().filter((e) => e.ch !== exclude);
      list.sort((a, b) => Math.hypot(a.pos.x - from.x, a.pos.z - from.z) - Math.hypot(b.pos.x - from.x, b.pos.z - from.z));
      return list[0] ?? null;
    },
  };
}

function setup(opts: { random?: () => number; adaptations?: string[]; files?: Record<string, unknown> } = {}) {
  const { content, errors } = loadContent(opts.files ?? files);
  expect(errors).toEqual([]);
  const store = new ContentStore(content!);
  const spawned: Spawned[] = [];
  const reg = new Registry();
  const types = new Set<string>();
  for (const a of content!.skills.values()) for (const s of a.states) for (const e of s.effects ?? []) types.add(e.type);
  for (const a of content!.adaptations.values()) JSON.stringify(a, (_k, v) => (v && typeof v.type === 'string' && typeof v !== 'string' ? (types.add(v.type), v) : v));
  const record = (ctx: EffectContext, d: Record<string, unknown>, type: string): void => {
    const n = (k: string) => (d[k] === undefined ? undefined : num(d[k] as number, ctx.vars));
    spawned.push({ type, tags: ctx.tags, depth: ctx.depth, count: n('count'), chain: n('chain'), damage: n('damage'), radius: n('radius'), pos: ctx.origin?.pos, dir: ctx.origin?.dir, who: ctx.ch });
  };
  for (const t of types) {
    reg.registerEffect(t, {
      defaults: t === 'projectile' ? { count: 1, chain: 0 } : undefined,
      spawn: (ctx, def) => {
        record(ctx, def, t);
        for (const c of def.onHit ?? []) ctx.spawn(c);
      },
    });
  }
  const positions = new Map<Character, Vec3>();
  const enemies: { ch: Character; pos: Vec3 }[] = [];
  const w = world(positions, () => enemies);
  const make = (defId: string, grants: string[] = opts.adaptations ?? []) => {
    const ch = new Character(defId);
    const def = content!.characters.get(defId)!;
    positions.set(ch, { x: 0, y: 0, z: 0 });
    for (const t of def.tags) ch.tags.add(t);
    const input = ch.add(new NoInput());
    const ad = new Adaptations({ store, def, registry: reg, world: w, random: opts.random ?? (() => 0) });
    const slots = new SlotController({ input, source: ad, registry: reg, spawn: ad.spawn });
    ch.add(ad);
    ch.add(slots);
    const ac = ch.add(new ActionController());
    const run = (skill: string) => {
      const a = new SkillAction(ad.skill(skill), ch, { registry: reg, spawn: ad.spawn });
      expect(ac.tryStart(a)).toBe(true);
      return a;
    };
    const tick = (s = DT) => {
      for (let t = 0; t < s - 1e-9; t += DT) ch.update(DT);
    };
    for (const id of grants) ad.grant(id);
    return { ch, ad, ac, run, tick, def };
  };
  return { make, spawned, positions, enemies, store, reg };
}

describe('Spore Shot (proc)', () => {
  it('a primary cast fires a spore with the right tags, dir and depth', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot'] });
    const p = make('player');
    p.run('swing_1');
    const spore = spawned.find((s) => s.tags.includes('spore'))!;
    expect(spore.tags).toEqual(expect.arrayContaining(['projectile', 'spore', 'proc', 'spore_shot']));
    expect(spore.depth).toBe(1);
    expect(spore.dir).toEqual(AIM);
  });

  it('chance by rank, and non-primary casts do not trigger it', () => {
    const rolls = [0.29, 0.31, 0.44, 0.46];
    let i = 0;
    const { make, spawned } = setup({ adaptations: ['spore_shot'], random: () => rolls[i++ % 4]! });
    const p = make('player');
    p.run('swing_1'); // 0.29 < 0.3 fires
    p.ac.forceEnd();
    p.run('swing_1'); // 0.31 no
    p.ac.forceEnd();
    expect(spawned.filter((s) => s.tags.includes('spore'))).toHaveLength(1);
    p.ad.grant('spore_shot'); // rank 2: 0.45
    p.ac.forceEnd();
    p.run('swing_1'); // 0.44 fires
    p.ac.forceEnd();
    p.run('swing_1'); // 0.46 no
    expect(spawned.filter((s) => s.tags.includes('spore'))).toHaveLength(2);
    p.ac.forceEnd();
    const before = spawned.length;
    p.run('dash');
    expect(spawned.filter((s) => s.tags.includes('spore'))).toHaveLength(2);
    expect(spawned.length).toBeGreaterThanOrEqual(before);
  });

  it('reports every roll (hit and miss) as procRoll with the final chance', () => {
    const rolls = [0.1, 0.9];
    let i = 0;
    const { make } = setup({ adaptations: ['spore_shot'], random: () => rolls[i++]! });
    const p = make('player');
    const seen: unknown[] = [];
    p.ch.events.on('procRoll', (e) => seen.push(e));
    p.run('swing_1');
    p.ac.forceEnd();
    p.run('swing_1');
    expect(seen).toEqual([
      { adaptation: 'spore_shot', on: 'cast', chance: 0.3, ok: true, depth: 0 },
      { adaptation: 'spore_shot', on: 'cast', chance: 0.3, ok: false, depth: 0 },
    ]);
  });

  it('is data only: revoking removes it', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot'] });
    const p = make('player');
    p.ad.revoke('spore_shot');
    p.run('swing_1');
    expect(spawned.some((s) => s.tags.includes('spore'))).toBe(false);
  });
});

describe('Mitosis + Synapse (mods)', () => {
  it('add count and spread and chain to projectiles by rank, base + adds', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot', 'mitosis', 'synapse'] });
    const p = make('player');
    p.run('swing_1');
    const spore = spawned.find((s) => s.tags.includes('spore'))!;
    expect(spore.count).toBe(2); // default 1 + rank 1
    expect(spore.chain).toBe(2);
    p.ac.forceEnd();
    p.ad.grant('mitosis');
    p.ad.grant('mitosis');
    p.ad.grant('synapse');
    p.run('swing_1');
    const last = spawned.filter((s) => s.tags.includes('spore')).at(-1)!;
    expect(last.count).toBe(1 + 3); // rank capped at 3
    expect(last.chain).toBe(4);
  });

  it('does not touch what the owner does not own (a germ projectile)', () => {
    const { make, spawned } = setup({ adaptations: ['mitosis', 'synapse'] });
    const player = make('player');
    const spitter = make('spitter', []);
    expect(player.ad.rankOf('mitosis')).toBe(1);
    spitter.run('spit');
    spitter.tick(1);
    const shot = spawned.find((s) => s.who === spitter.ch && s.type === 'projectile')!;
    expect(shot.count).toBeUndefined();
    expect(shot.chain).toBeUndefined();
  });

  it('mods only match their tags: swing is not a projectile', () => {
    const { make, spawned } = setup({ adaptations: ['mitosis'] });
    const p = make('player');
    p.run('swing_1');
    p.tick(0.2);
    expect(spawned.find((s) => s.type === 'swing')!.count).toBeUndefined();
  });

  it('removing a mod is clean', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot', 'mitosis'] });
    const p = make('player');
    p.ad.revoke('mitosis');
    p.run('swing_1');
    expect(spawned.find((s) => s.tags.includes('spore'))!.count).toBeUndefined(); // untouched: the effect type's own default applies
  });
});

describe('Lunge (rewrite) and Charged Slam (bind + mod)', () => {
  it('lunge adds a lunge tag with rank values to the first state of primary melee skills', () => {
    const { make } = setup({ adaptations: ['lunge'] });
    const p = make('player');
    const swing = p.ad.skill('swing_2');
    expect(swing.states[0]!.tags).toMatchObject({ lunge: { speed: 18, seekRange: 6, seekAngle: 50 } });
    expect(swing.states[1]!.tags?.lunge).toBeUndefined();
    expect(p.ad.skill('dash').states[0]!.tags).not.toHaveProperty('lunge');
    p.ad.grant('lunge');
    p.ad.grant('lunge');
    expect(p.ad.skill('swing_2').states[0]!.tags).toMatchObject({ lunge: { seekRange: 10 } });
    p.ad.revoke('lunge');
    expect(p.ad.skill('swing_2').states[0]!.tags?.lunge).toBeUndefined();
  });

  it('a running action keeps its def; the next one is rebuilt', () => {
    const { make } = setup();
    const p = make('player');
    const a = p.run('swing_1');
    p.ad.grant('lunge');
    expect(a.def.states[0]!.tags?.lunge).toBeUndefined();
    p.ac.forceEnd();
    expect(p.run('swing_1').def.states[0]!.tags?.lunge).toBeDefined();
  });

  it('charged slam binds airHold on primary and scales slam radius by rank', () => {
    const { make, spawned } = setup({ adaptations: ['charged_slam'] });
    const p = make('player');
    expect(p.ad.slot('primary')).toMatchObject({ airHold: 'charged_slam', airTap: 'air_slam', repeat: true });
    p.run('charged_slam');
    p.ac.forceEnd();
    const a = p.run('air_slam');
    a.vars.charge = 0;
    p.tick(0.2);
    a.signal('landed');
    p.tick(0.1);
    expect(spawned.find((s) => s.type === 'shockwave')!.radius).toBe(3); // rank 1: x1
    p.ad.revoke('charged_slam');
    expect(p.ad.slot('primary')!.airHold).toBeUndefined();
  });

  it('charged slam rank 2 radius x1.3 on an expression', () => {
    const { make, spawned } = setup({ adaptations: ['charged_slam', 'charged_slam'] });
    const p = make('player');
    const a = p.run('charged_slam');
    a.vars.charge = 1;
    p.tick(0.2);
    a.signal('release');
    p.tick(0.05);
    a.signal('landed');
    p.tick(0.1);
    expect(spawned.find((s) => s.type === 'shockwave')!.radius).toBeCloseTo((3 + 3) * 1.3);
  });
});

describe('Procs: events, filters, depth', () => {
  it('Shockwave Rings: dash event with cooldown and per-rank count', () => {
    const { make, spawned } = setup({ adaptations: ['shockwave_rings', 'shockwave_rings'] });
    const p = make('player');
    p.ch.events.emit('cast', { skill: 'dash', tags: ['dash'] });
    expect(spawned.filter((s) => s.type === 'ring').map((s) => s.count)).toEqual([2]);
    p.ch.events.emit('cast', { skill: 'dash', tags: ['dash'] });
    expect(spawned.filter((s) => s.type === 'ring')).toHaveLength(1); // cooldown 0.5
    p.tick(0.6);
    p.ch.events.emit('cast', { skill: 'dash', tags: ['dash'] });
    expect(spawned.filter((s) => s.type === 'ring')).toHaveLength(2);
  });

  it('Infection: hit on a primary infects the target; kill of an infected germ fires toward the nearest germ', () => {
    const { make, spawned, positions, enemies } = setup({ adaptations: ['infection'] });
    const p = make('player');
    const g1 = make('chaser', []);
    const g2 = make('chaser', []);
    positions.set(g1.ch, { x: 5, y: 0, z: 0 });
    positions.set(g2.ch, { x: 8, y: 0, z: 0 });
    enemies.push({ ch: g2.ch, pos: positions.get(g2.ch)! });
    p.ch.events.emit('hit', { tags: ['swing', 'primary'], target: g1.ch, depth: 0 });
    const st = spawned.find((s) => s.type === 'status')!;
    expect(st.pos).toEqual({ x: 5, y: 0, z: 0 });
    // not infected: nothing on kill
    p.ch.events.emit('kill', { tags: ['swing', 'primary'], target: g1.ch, depth: 0 });
    expect(spawned.some((s) => s.type === 'projectile')).toBe(false);
    g1.ch.tags.add('infected');
    p.ch.events.emit('kill', { tags: ['swing', 'primary'], target: g1.ch, depth: 0 });
    const shot = spawned.find((s) => s.type === 'projectile')!;
    expect(shot.dir).toEqual({ x: 1, y: 0, z: 0 });
    expect(spawned.filter((s) => s.type === 'status').length).toBe(2); // onHit child went through the pipeline too
  });

  it('nobody to infect: the kill proc does not fire', () => {
    const { make, spawned } = setup({ adaptations: ['infection'] });
    const p = make('player');
    const g = make('chaser', []);
    g.ch.tags.add('infected');
    p.ch.events.emit('kill', { tags: [], target: g.ch });
    expect(spawned).toHaveLength(0);
  });

  it('proc depth: a spore that hits at depth 1 may proc again at half chance; depth 2 never procs', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot'], random: () => 0.1 });
    const p = make('player');
    // hits by depth: 0 chance 0.3, 1 -> 0.15, 2 -> blocked
    const fire = (depth: number) => p.ch.events.emit('cast', { skill: 'x', tags: ['primary'], depth } as never);
    fire(0);
    fire(1);
    expect(spawned).toHaveLength(2);
    fire(2);
    expect(spawned).toHaveLength(2);
    expect(spawned[1]!.depth).toBe(2);
  });

  it('chance is scaled x0.5 per depth', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot'], random: () => 0.2 });
    const p = make('player');
    p.ch.events.emit('cast', { skill: 'x', tags: ['primary'], depth: 1 } as never); // 0.3 * 0.5 = 0.15 < 0.2
    expect(spawned).toHaveLength(0);
    p.ch.events.emit('cast', { skill: 'x', tags: ['primary'], depth: 0 } as never);
    expect(spawned).toHaveLength(1);
  });

  it('every + min filters (data only)', () => {
    const f = { ...files, 'data/adaptations/test_every.json': { id: 'test_every', name: 't', desc: '', kind: 'proc', maxRank: 1, rules: [{ proc: { on: 'land', every: 3, min: { fallHeight: 2 }, spawn: { type: 'ring' } } }] } };
    const { make, spawned } = setup({ files: f, adaptations: ['test_every'] });
    const p = make('player');
    for (const h of [1, 3, 3, 3, 3, 3]) p.ch.events.emit('landed', { fallHeight: h });
    expect(spawned.filter((s) => s.type === 'ring')).toHaveLength(1); // fires on the 3rd qualifying land (5 qualify -> 1 at #3)
  });
});

describe('Cytokine Storm (risky mod + proc)', () => {
  it('doubles proc chances and costs 1 HP per proc, without looping', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot', 'cytokine_storm'], random: () => 0.55 });
    const p = make('player');
    p.run('swing_1'); // 0.3 x 2 = 0.6 > 0.55: fires
    expect(spawned.filter((s) => s.tags.includes('spore'))).toHaveLength(1);
    const drawbacks = spawned.filter((s) => s.type === 'damageSelf');
    expect(drawbacks).toHaveLength(1);
    expect(drawbacks[0]!.tags).toContain('drawback');
  });

  it('without it the same roll fails', () => {
    const { make, spawned } = setup({ adaptations: ['spore_shot'], random: () => 0.55 });
    make('player').run('swing_1');
    expect(spawned.some((s) => s.tags.includes('spore'))).toBe(false);
  });
});

describe('Adaptations: ownership', () => {
  it('rank caps at maxRank, owned() lists in grant order, unknown id throws', () => {
    const { make } = setup();
    const p = make('player');
    expect(p.ad.grant('synapse')).toBe(1);
    expect(p.ad.grant('synapse')).toBe(2);
    expect(p.ad.grant('synapse')).toBe(2);
    p.ad.grant('lunge');
    expect(p.ad.owned()).toEqual([{ id: 'synapse', rank: 2 }, { id: 'lunge', rank: 1 }]);
    expect(() => p.ad.grant('nope')).toThrow(/does not exist/);
  });

  it('hot reload rebuilds skills', () => {
    const { make, store } = setup({ adaptations: ['lunge'] });
    const p = make('player');
    expect(p.ad.skill('swing_1').states[0]!.tags).toHaveProperty('lunge');
    const f = structuredClone(files) as Record<string, any>;
    const key = Object.keys(f).find((k) => k.endsWith('adaptations/lunge.json'))!;
    f[key].rules[0].rewrite.addTags = { lunge: { speed: 99 } };
    expect(store.reload(f)).toEqual([]);
    expect((p.ad.skill('swing_1').states[0]!.tags as any).lunge.speed).toBe(99);
  });

  it('emits adaptationChanged', () => {
    const { make } = setup();
    const p = make('player');
    const seen: unknown[] = [];
    p.ch.events.on('adaptationChanged', (e) => seen.push(e));
    p.ad.grant('mitosis');
    p.ad.revoke('mitosis');
    expect(seen).toEqual([{ id: 'mitosis', rank: 1 }, { id: 'mitosis', rank: 0 }]);
  });
});
