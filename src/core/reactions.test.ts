import { describe, expect, it } from 'vitest';
import { ActionController } from './actions';
import { Character } from './character';
import { loadContent } from './content/loader';
import { readDataDir } from './content/readDataDir';
import { Reactions } from './reactions';
import { Registry } from './registry';
import { ContentSkillSource, SlotController } from './slots';
import { SkillAction } from './skill';

const content = loadContent(readDataDir('src/core/fixtures')).content!;
const DT = 1 / 60;
const hit = (hp: number) => ({ amount: 1, hp, source: null, dir: { x: 1, z: 0 }, tags: [] as string[] });

function setup(defId = 'chaser') {
  const reg = new Registry();
  reg.registerEffect('vfx', { spawn: () => {} });
  reg.registerEffect('shake', { spawn: () => {} });
  const def = structuredClone(content.characters.get(defId)!);
  const ch = new Character(defId);
  const source = new ContentSkillSource({ content }, def);
  const ac = ch.add(new ActionController());
  ch.add(new Reactions({ reactions: () => def.reactions, source, registry: reg, spawn: () => {} }));
  const log: string[] = [];
  ch.events.on('actionStart', (e) => log.push(`start:${e.id}`));
  ch.events.on('actionEnd', (e) => log.push(`end:${e.id}:${e.reason}`));
  let despawned = 0;
  ch.events.on('despawn', () => despawned++);
  const run = (sec: number) => {
    for (let t = 0; t < sec; t += DT) ch.update(DT);
  };
  return { ch, ac, log, run, reg, source, despawned: () => despawned };
}

describe('Reactions', () => {
  it('damaged starts the mapped skill', () => {
    const s = setup();
    s.ch.events.emit('damaged', hit(5));
    expect(s.ac.current?.id).toBe('stagger');
    s.run(0.4);
    expect(s.ac.current).toBeNull();
    expect(s.log).toEqual(['start:stagger', 'end:stagger:finished']);
  });

  it('the killing blow plays die only, then despawns once', () => {
    const s = setup();
    s.ch.events.emit('damaged', hit(0));
    s.ch.events.emit('death', { source: null });
    expect(s.log).toEqual(['start:die']);
    expect(s.ch.tags.has('dead')).toBe(true);
    expect(s.despawned()).toBe(0);
    s.run(0.5);
    expect(s.log).toEqual(['start:die', 'end:die:finished']);
    expect(s.despawned()).toBe(1);
    s.run(0.5);
    expect(s.despawned()).toBe(1);
  });

  it('death interrupts a running stagger and ignores later hits', () => {
    const s = setup();
    s.ch.events.emit('damaged', hit(3));
    s.ch.events.emit('death', { source: null });
    expect(s.log).toEqual(['start:stagger', 'end:stagger:interrupted', 'start:die']);
    s.ch.events.emit('damaged', hit(2));
    expect(s.log).toHaveLength(3);
  });

  it('a lower-priority reaction does not cut a higher-priority action', () => {
    const s = setup('player');
    s.ac.tryStart(new SkillAction({ ...content.skills.get('stagger')!, id: 'big', priority: 9 }, s.ch, { registry: s.reg, spawn: () => {} }));
    s.ch.events.emit('damaged', hit(5));
    expect(s.ac.current?.id).toBe('big');
  });

  it('player hurt: invulnerable for the 0.5 s of the hurt + safe states, then not', () => {
    const s = setup('player');
    s.ch.events.emit('damaged', hit(5));
    expect(s.ac.current?.id).toBe('hurt');
    expect(s.ch.tags.has('invulnerable')).toBe(true);
    s.run(0.3); // past the stagger, still in the safe beat
    expect(s.ch.tags.has('invulnerable')).toBe(true);
    s.run(0.3);
    expect(s.ch.tags.has('invulnerable')).toBe(false);
  });

  it('dead characters cannot cast through the slot layer', () => {
    const s = setup('player');
    const source = new ContentSkillSource({ content }, content.characters.get('player')!);
    const slots = s.ch.add(new SlotController({
      input: { down: (b) => b === 'primary', held: (b) => b === 'primary', up: () => false },
      source, registry: s.reg, spawn: () => {},
    }));
    s.ch.tags.add('dead');
    slots.update(DT);
    expect(s.ac.current).toBeNull();
  });

  it('no mapping, no reaction', () => {
    const s = setup();
    const ch = new Character('x');
    ch.add(new ActionController());
    ch.add(new Reactions({ reactions: () => ({}), source: s.source, registry: s.reg }));
    ch.events.emit('damaged', hit(1));
    expect(ch.get(ActionController).current).toBeNull();
  });
});
