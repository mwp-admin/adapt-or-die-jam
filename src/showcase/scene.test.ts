// The Scene's data must run on the real game's data: known germs, bosses, biomes, music and adaptations; a timeline in order.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUTTONS } from '../game/input/Input';
import type { MomentEntry } from './momentPlayer';
import { type SceneData, packWho, sceneMoment } from './sceneData';

const data = JSON.parse(readFileSync('public/samples/showcase.json', 'utf8')) as { scene: SceneData; music: { id: string }[] };
const scene = data.scene;
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;

function ids(m: MomentEntry): Set<string> {
  const out = new Set(['player', ...m.targets.map((t, i) => t.id ?? `g${i}`)]);
  let n = 0;
  for (const s of m.script) if (s.spawn) out.add(s.spawn.id ?? `s${n++}`);
  return out;
}

describe('showcase.json scene', () => {
  it('has the three environments, each with a pack slot per germ', () => {
    expect(scene.envs.map((e) => e.id)).toEqual(['lungs', 'gut', 'brain']);
    for (const e of scene.envs) expect(e.pack, e.id).toHaveLength(scene.slots.length);
  });
  it('names real biomes, music, germs, bosses and adaptations', () => {
    for (const e of scene.envs) {
      expect(existsSync(`data/world/biomes/${e.biome}.json`), `${e.id}: biome`).toBe(true);
      expect(data.music.some((m) => m.id === e.music), `${e.id}: music ${e.music}`).toBe(true);
      for (const who of [...e.pack, e.boss]) expect(existsSync(`data/characters/${who}.json`), `${e.id}: ${who}`).toBe(true);
    }
    for (const a of scene.pick) expect(existsSync(`data/adaptations/${a}.json`), a).toBe(true);
  });
  it('plays a scripted fight per environment and a boss fight, in order, inside the loop', () => {
    for (const e of scene.envs) {
      for (const boss of [false, true]) {
        const m = sceneMoment(scene, e, boss);
        const known = ids(m);
        let last = 0;
        for (const s of m.script) {
          expect(s.t, `${m.id}`).toBeGreaterThanOrEqual(last);
          expect(s.t + (s.hold ?? 0), `${m.id} t=${s.t}`).toBeLessThan(m.loop);
          expect(known.has(s.actor ?? 'player'), `${m.id}: actor ${s.actor}`).toBe(true);
          if (s.press) expect(BUTTONS as readonly string[]).toContain(s.press);
          if (s.spawn) expect(existsSync(`data/characters/${s.spawn.who}.json`), `${m.id}: spawn ${s.spawn.who}`).toBe(true);
          last = s.t;
        }
      }
    }
  });
  it('a pack:N spawn takes the environment\'s germ', () => {
    const gut = scene.envs.find((e) => e.id === 'gut')!;
    expect(packWho(gut, 'pack:2')).toBe(gut.pack[2]);
    expect(packWho(gut, 'coccus')).toBe('coccus');
  });
  it('the pick card is the last beat and the loop leaves room to show it', () => {
    const pick = scene.script.find((s) => s.cue === 'pick')!;
    expect(pick).toBeDefined();
    expect(scene.loop - pick.t).toBeGreaterThan(3);
  });
  it('is between 15 and 20 seconds', () => {
    expect(scene.loop).toBeGreaterThanOrEqual(15);
    expect(scene.loop).toBeLessThanOrEqual(20);
  });
  it('knows no one by name in the public data', () => {
    expect(JSON.stringify(scene)).not.toMatch(/kreso/i);
  });
});
