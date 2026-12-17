import { describe, expect, it } from 'vitest';
import { ContentStore, formatError, loadContent, mergeExtends } from './loader';
import { readDataDir } from './readDataDir';

const real = () => readDataDir('src/core/fixtures');

function withFile(path: string, data: unknown): Record<string, unknown> {
  return { ...real(), [path]: data };
}

function messages(files: Record<string, unknown>, opts = {}): string[] {
  return loadContent(files, opts).errors.map(formatError);
}

describe('loadContent: real data/', () => {
  it('loads every file in data/ with zero errors', () => {
    const { content, errors } = loadContent(real());
    expect(errors.map(formatError)).toEqual([]);
    // lower bounds: every new skill/germ/adaptation would otherwise break this count for whoever adds it
    expect(content!.skills.size).toBeGreaterThanOrEqual(18);
    expect(content!.characters.size).toBeGreaterThanOrEqual(7);
    expect(content!.adaptations.size).toBeGreaterThanOrEqual(9);
    expect(content!.config.inputBuffer).toBe(0.12);
    expect(content!.tuning.waves.list.length).toBeGreaterThan(0);
  });

  it('resolves extends: swing_2 inherits swing_1 and overrides only what it lists', () => {
    const { content } = loadContent(real());
    const s1 = content!.skills.get('swing_1')!;
    const s2 = content!.skills.get('swing_2')!;
    expect(s2.id).toBe('swing_2');
    expect(s2.tags).toEqual(s1.tags);
    expect(s2.states.map((s) => s.name)).toEqual(['windup', 'strike', 'recover', 'follow']);
    expect(s2.states[1]!.effects![0]).toMatchObject({ type: 'swing', damage: 16, vfx: 'arc_left', radius: 2 });
    expect(s1.states[1]!.effects![0]!.damage).toBe(14);
  });

  it('checks effect types against the registry when given', () => {
    const all = ['swing', 'hitbox', 'projectile', 'shockwave', 'ring', 'lob', 'zone', 'area', 'status', 'damageSelf', 'shake', 'hitstop', 'vfx', 'sfx'];
    expect(messages(real(), { effectTypes: all })).toEqual([]);
    const errs = messages(real(), { effectTypes: all.filter((t) => t !== 'hitstop') });
    expect(errs.some((e) => e.startsWith('data/skills/swing_1.json › states[1].effects[0].onHit[0].type: unknown effect type "hitstop"'))).toBe(true);
  });
});

describe('loadContent: bosses (real data/)', () => {
  const all = () => readDataDir('data');
  const find = (suffix: string) => Object.keys(all()).find((k) => k.endsWith(suffix))!;

  it('rejects minRange >= maxRange, duplicate phase ids and a character that does not point back', () => {
    const bk = find('bosses/spore_queen.json');
    const b = structuredClone(all()[bk]) as any;
    b.phases[0].patterns[0].minRange = 30;
    expect(messages({ ...all(), [bk]: b }).some((m) => m.includes('minRange must be below maxRange'))).toBe(true);

    const d = structuredClone(all()[bk]) as any;
    d.phases[1].id = d.phases[0].id;
    expect(messages({ ...all(), [bk]: d }).some((m) => m.includes('duplicate phase id'))).toBe(true);

    const ck = find('characters/spore_queen.json');
    const c = structuredClone(all()[ck]) as any;
    c.input = { ai: 'boss', boss: 'other' };
    expect(messages({ ...all(), [ck]: c }).some((m) => m.includes('must have input'))).toBe(true);
  });
});

describe('loadContent: errors name file, path and reason', () => {
  it('id must match the file name', () => {
    const files = withFile('skills/swing_9.json', { id: 'swing_x', states: [{ name: 'a', duration: 1 }] });
    expect(messages(files)).toContain('data/skills/swing_9.json › id: must equal the file name "swing_9" (got "swing_x")');
  });

  it('unknown fields are errors (typos)', () => {
    const files = withFile('skills/oops.json', { id: 'oops', states: [{ name: 'a', duration: 1, stear: 0.2 }] });
    expect(messages(files).some((e) => e.startsWith('data/skills/oops.json › states[0]') && e.includes('stear'))).toBe(true);
  });

  it('bad expressions are caught at load', () => {
    const files = withFile('skills/oops.json', { id: 'oops', states: [{ name: 'a', duration: '1 + chrage' }] });
    expect(messages(files).some((e) => e.includes('states[0].duration') && e.includes("unknown name 'chrage'"))).toBe(true);
  });

  it('missing skill references in slots, reactions and binds', () => {
    const r = real();
    const player = structuredClone(r['characters/player.json']) as { slots: { primary: { hold: string } } };
    player.slots.primary.hold = 'spinn';
    expect(messages({ ...r, 'characters/player.json': player })).toEqual([
      'data/characters/player.json › slots.primary.hold: unknown skill "spinn"',
    ]);
  });

  it('per-rank arrays must have maxRank entries', () => {
    const r = real();
    const ad = structuredClone(r['adaptations/mitosis.json']) as { maxRank: number };
    ad.maxRank = 2;
    expect(messages({ ...r, 'adaptations/mitosis.json': ad })).toEqual([
      'data/adaptations/mitosis.json › look[0].count: per-rank array has 3 values but maxRank is 2',
      'data/adaptations/mitosis.json › rules[0].mod.add.count: per-rank array has 3 values but maxRank is 2',
    ]);
  });

  it('rank arrays are not allowed in skills', () => {
    const files = withFile('skills/oops.json', { id: 'oops', states: [{ name: 'a', duration: [1, 2] }] });
    expect(messages(files)).toContain('data/skills/oops.json › states[0].duration: per-rank arrays are only allowed in adaptations');
  });

  it('extends: unknown parent and cycles', () => {
    expect(messages(withFile('skills/a.json', { id: 'a', extends: 'nope' }))).toContain('data/skills/a.json › extends: unknown parent "nope"');
    const cyc = { ...real(), 'skills/a.json': { id: 'a', extends: 'b' }, 'skills/b.json': { id: 'b', extends: 'a' } };
    expect(messages(cyc)).toContain('data/skills/a.json › extends: extends cycle: a → b → a');
  });

  it('waves reference real characters', () => {
    const r = real();
    const waves = structuredClone(r['tuning/waves.json']) as { list: Record<string, number>[] };
    waves.list[0] = { chasr: 3 };
    expect(messages({ ...r, 'tuning/waves.json': waves })).toEqual(['data/tuning/waves.json › list[0].chasr: unknown character "chasr"']);
  });

  it('rooms/ and tuning/camera are validated', () => {
    const room = { id: 'r', floor: { y: 0, size: [8, 8] }, spawn: [0, 0, 0], boxes: [{ pos: [0, 1, 0], size: [1, 2, 0], kind: 'wall' }] };
    expect(messages(withFile('rooms/r.json', room))).toEqual(['data/rooms/r.json › boxes[0].size[2]: Too small: expected number to be >0']);
    const { content } = loadContent(withFile('rooms/r.json', { ...room, boxes: [] }));
    expect(content!.rooms.get('r')!.dummies).toEqual([]);
    expect(content!.tuning.camera.fov).toBeGreaterThan(0);
    const cam = { ...(real()['tuning/camera.json'] as object), pitchDeg: 120 };
    expect(messages(withFile('tuning/camera.json', cam))).toHaveLength(1);
  });

  it('files outside the known folders are errors', () => {
    expect(messages(withFile('weapons/x.json', { id: 'x' }))).toEqual([
      'data/weapons/x.json: unexpected file: use characters/, skills/, adaptations/, rooms/, bosses/, encounters/, tuning/ or config.json',
    ]);
  });
});

describe('mergeExtends', () => {
  it('merges objects by key and arrays by index', () => {
    expect(mergeExtends({ a: 1, b: [1, { x: 1, y: 2 }, 3] }, { b: [{}, { y: 5 }] })).toEqual({ a: 1, b: [1, { x: 1, y: 5 }, 3] });
  });
});

describe('ContentStore', () => {
  it('reload keeps the old content on error and reports it', () => {
    const { store } = ContentStore.load(real());
    const before = store!.content;
    let changes = 0;
    store!.onChange(() => changes++);
    const errs = store!.reload(withFile('skills/jump.json', { id: 'jump', states: [] }));
    expect(errs.map(formatError)).toEqual(['data/skills/jump.json › states: a skill needs at least one state']);
    expect(store!.content).toBe(before);
    expect(changes).toBe(0);
  });

  it('reload swaps content and notifies on success', () => {
    const { store } = ContentStore.load(real());
    let seen = 0;
    store!.onChange((c) => (seen = c.skills.get('dash')!.priority));
    const dash = { ...(real()['skills/dash.json'] as object), priority: 3 };
    expect(store!.reload(withFile('skills/dash.json', dash))).toEqual([]);
    expect(seen).toBe(3);
  });
});
