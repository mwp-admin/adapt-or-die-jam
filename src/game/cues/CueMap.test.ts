import { describe, expect, it } from 'vitest';
import { Character } from '../../core';
import { TUNING } from '../../core/content/schema';
import cuesJson from '../../../data/tuning/cues.json';
import { HitstopComponent } from '../combat/HitstopComponent';
import { type CueSinks, CuePlayer, resolveCue, weightOf } from './CueMap';

const cues = TUNING.cues.parse(cuesJson);
const at = { x: 1, y: 0, z: 2 };

function recorder() {
  const log: string[] = [];
  const sinks: CueSinks = {
    smear: (style, _at, i) => void log.push(`smear ${style} r${i.radius} a${Math.round(i.arc)}`),
    emit: (recipe, _at, o) => void log.push(`emit ${recipe}${o?.scale ? ` x${o.scale}` : ''}`),
    fx: (name) => void log.push(`fx ${name}`),
    sfx: (name, o) => void log.push(`sfx ${name}${o.pitch ? ` p${o.pitch}` : ''}${o.volume ? ` v${o.volume}` : ''}`),
    shake: (a) => void log.push(`shake ${a}`),
  };
  return { log, player: new CuePlayer(() => cues.rules, sinks) };
}

describe('cue map', () => {
  it('weight: named, else a weight word among the tags (heaviest wins), else light', () => {
    expect(weightOf({})).toBe('light');
    expect(weightOf({ tags: ['melee', 'heavy'] })).toBe('heavy');
    expect(weightOf({ tags: ['heavy', 'boss'] })).toBe('boss');
    expect(weightOf({ weight: 'finisher', tags: ['boss'] })).toBe('finisher');
  });

  it('the most specific rule wins: tags beat nothing, a named weight beats none, a later rule wins a tie', () => {
    const r = (event: 'swing' | 'hit', tags?: string[], weight?: 'light' | 'heavy', n = 1) => ({ when: { event, tags, weight }, do: [{ shake: n }] });
    const rules = [r('swing'), r('swing', ['sword']), r('swing', ['sword'], 'heavy'), r('swing', ['sword'], 'heavy', 2), r('hit')];
    expect(resolveCue(rules, { event: 'swing', tags: ['melee'] })).toBe(rules[0]);
    expect(resolveCue(rules, { event: 'swing', tags: ['melee', 'sword'] })).toBe(rules[1]);
    expect(resolveCue(rules, { event: 'swing', tags: ['sword', 'heavy'] })).toBe(rules[3]);
    expect(resolveCue(rules, { event: 'kill' })).toBeUndefined();
  });

  it('a sword swing, a spear stab and a germ swing look and sound different; a finisher is bigger than a light swing', () => {
    const { log, player } = recorder();
    player.play({ event: 'swing', tags: ['primary', 'sword'], shape: { radius: 2, arc: 110 }, at });
    player.play({ event: 'swing', tags: ['primary', 'spear'], shape: { shape: 'rect', length: 3.4, width: 1 }, at });
    player.play({ event: 'swing', tags: ['bite'], shape: { radius: 1.4, arc: 80 }, at });
    player.play({ event: 'swing', tags: ['sword', 'finisher'], shape: { radius: 2.4, arc: 160 }, at });
    expect(log).toEqual([
      'smear arc_right r2 a110',
      'sfx sword_swing',
      'smear thrust r3.4 a0',
      'sfx spear_swing',
      'smear swing r1.4 a80',
      'smear arc_big r2.4 a160',
      'sfx sword_finisher',
      'shake 0.04',
    ]);
  });

  it("a skill's own look wins over the rule's smear", () => {
    const { log, player } = recorder();
    player.play({ event: 'swing', tags: ['sword'], look: 'arc_left', shape: { radius: 2, arc: 110 }, at });
    expect(log[0]).toBe('smear arc_left r2 a110');
  });

  it('a hit is heavier by weight: louder camera, longer hitstop, its own sound; power scales them', () => {
    const { log, player } = recorder();
    const source = new Character('player');
    source.add(new HitstopComponent());
    const target = new Character('germ');
    target.add(new HitstopComponent());
    player.play({ event: 'hit', at, source, target });
    const light = source.get(HitstopComponent).remaining;
    source.get(HitstopComponent).remaining = 0;
    player.play({ event: 'hit', tags: ['finisher'], at, source, target });
    expect(source.get(HitstopComponent).remaining).toBeGreaterThan(light);
    expect(target.get(HitstopComponent).remaining).toBe(source.get(HitstopComponent).remaining);
    expect(log).toEqual(['sfx hit', 'shake 0.07', 'sfx hit_finisher', 'shake 0.3']);
    log.length = 0;
    player.play({ event: 'hit', at, power: 2 });
    expect(log).toEqual(['sfx hit v2', 'shake 0.14']);
  });

  it('every event the engine emits has a rule, so nothing is silent by accident', () => {
    for (const event of ['windup', 'swing', 'hit', 'kill', 'hurt', 'land', 'dash', 'adapt', 'death', 'shot', 'zone'] as const) {
      expect(resolveCue(cues.rules, { event }), event).toBeDefined();
    }
  });
});
