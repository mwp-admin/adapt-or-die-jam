import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../physics/World';
import { stepCharacter } from '../combat/HitstopComponent';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { loadContent, formatError } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';

describe('sfx effect', () => {
  it('dash and jump ask for their sounds', () => {
    const fx = makeCombat();
    const p = makeBody(new PhysicsWorld(), new Vector3(), undefined, fx);
    p.cast('dash');
    p.run(0.1);
    expect(fx.sfx.map((s) => s.name)).toContain('dash');
    p.run(0.5);
    p.cast('jump');
    p.run(0.1);
    expect(fx.sfx.map((s) => s.name)).toContain('jump');
  });

  it('a swing whooshes at once, and thwacks only when it connects', () => {
    const world = new PhysicsWorld();
    const miss = makeCombat();
    const p = makeBody(world, new Vector3(), undefined, miss);
    p.cast('swing_1');
    p.run(0.4);
    expect(miss.sfx.map((s) => s.name)).toEqual(['sword_swing']);

    const fx = makeCombat();
    const w2 = new PhysicsWorld();
    const q = makeBody(w2, new Vector3(), undefined, fx);
    const g = makeBody(w2, new Vector3(0, 0, 1.5), CONTENT.characters.get('coccus')!, fx);
    for (let i = 0; i < 6; i++) for (const b of [q, g]) stepCharacter(b.ch, DT);
    q.cast('swing_1');
    for (let i = 0; i < 30; i++) for (const b of [q, g]) stepCharacter(b.ch, DT);
    expect(fx.sfx.map((s) => s.name).sort()).toEqual(['hit', 'sword_swing']);
  });

  it('the combo climbs in pitch and the finisher is a heavier sound', () => {
    const hitOf = (skill: string) => {
      const fx = makeCombat();
      const w = new PhysicsWorld();
      const q = makeBody(w, new Vector3(), undefined, fx);
      const g = makeBody(w, new Vector3(0, 0, 1.5), CONTENT.characters.get('fluke')!, fx);
      for (let i = 0; i < 6; i++) for (const b of [q, g]) stepCharacter(b.ch, DT);
      q.cast(skill);
      for (let i = 0; i < 40; i++) for (const b of [q, g]) stepCharacter(b.ch, DT);
      return fx.sfx.filter((s) => s.name.startsWith('hit'));
    };
    const [one, two, three] = [hitOf('swing_1'), hitOf('swing_2'), hitOf('swing_3')];
    expect(one).toEqual([{ name: 'hit', pitch: undefined }]);
    expect(two[0]!.pitch).toBeGreaterThan(1);
    expect(three[0]!.name).toBe('hit_heavy');
  });
});

describe('loader: sfx names', () => {
  it('an effect naming a sound that has no preset is an error', () => {
    const files = readDataDir('src/core/fixtures');
    const skill = structuredClone(files['skills/dash.json']) as { states: { effects?: { sfx?: string }[] }[] };
    skill.states[0]!.effects!.at(-1)!.sfx = 'whoosh_typo';
    const errs = loadContent({ ...files, 'skills/dash.json': skill }).errors.map(formatError);
    expect(errs.join('\n')).toContain('unknown sfx "whoosh_typo"');
  });

  it('an event mapped to a missing preset is an error', () => {
    const files = readDataDir('src/core/fixtures');
    const t = structuredClone(files['tuning/sfx.json']) as { events: Record<string, { sfx: string }> };
    t.events.kill!.sfx = 'nope';
    const errs = loadContent({ ...files, 'tuning/sfx.json': t }).errors.map(formatError);
    expect(errs.join('\n')).toContain('events.kill.sfx');
  });

  it('an oscillator layer without a freq is an error', () => {
    const files = readDataDir('src/core/fixtures');
    const t = structuredClone(files['tuning/sfx.json']) as { presets: Record<string, { layers: Record<string, unknown>[] }> };
    delete t.presets.hit!.layers[0]!.freq;
    const errs = loadContent({ ...files, 'tuning/sfx.json': t }).errors.map(formatError);
    expect(errs.join('\n')).toContain('need a freq');
  });
});
