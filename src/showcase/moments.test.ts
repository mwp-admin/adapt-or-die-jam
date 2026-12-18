// Every moment must run on the real game's data: known characters, a known weapon, real buttons, steps in time order.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUTTONS } from '../game/input/Input';
import type { MomentEntry } from './momentsTab';

const moments = (JSON.parse(readFileSync('public/samples/showcase.json', 'utf8')) as { moments: MomentEntry[] }).moments;

describe('public/samples/showcase.json moments', () => {
  it('has unique ids and something to play', () => {
    expect(moments.length).toBeGreaterThan(0);
    expect(new Set(moments.map((m) => m.id)).size).toBe(moments.length);
  });
  it('names real characters and weapons', () => {
    for (const m of moments) {
      for (const t of m.targets) expect(existsSync(`data/characters/${t.who}.json`), `${m.id}: ${t.who}`).toBe(true);
      if (m.weapon) expect(existsSync(`data/meta/weapons/${m.weapon}.json`), `${m.id}: weapon ${m.weapon}`).toBe(true);
    }
  });
  it('scripts press real buttons for real actors, in order, inside the loop', () => {
    for (const m of moments) {
      const ids = new Set(['player', ...m.targets.map((t, i) => t.id ?? `g${i}`)]);
      let last = 0;
      for (const s of m.script) {
        expect(ids.has(s.actor ?? 'player'), `${m.id}: actor ${s.actor}`).toBe(true);
        if (s.press) expect(BUTTONS as readonly string[]).toContain(s.press);
        expect(s.t).toBeGreaterThanOrEqual(last);
        expect(s.t + (s.hold ?? 0)).toBeLessThan(m.loop);
        last = s.t;
      }
    }
  });
});

describe('moment stage envs', () => {
  it('only name stage envs that exist, with a camera and light', async () => {
    const { stageConfig } = await import('./stages');
    for (const m of moments.filter((x) => x.stage)) {
      const cfg = stageConfig(m.stage!);
      expect(cfg, `${m.id}: stage ${m.stage}`).toBeDefined();
      expect(cfg!.camera.distance).toBeGreaterThan(0);
      expect(cfg!.light.background).toMatch(/^#/);
    }
  });
});
