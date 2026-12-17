// Every sample the showcase lists must be real: sfx/music files exist, vfx steps name real recipes.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import particles from '../../data/tuning/particles.json';
import smear from '../../data/tuning/smear.json';

const data = JSON.parse(readFileSync('public/samples/showcase.json', 'utf8')) as {
  vfx: { id: string; dur: number; steps: { do: string; recipe?: string; style?: string; land?: string[]; tick?: string; t?: number }[] }[];
  sfx: { id: string; files: string[]; coming?: boolean }[];
  music: { id: string; file: string; coming?: boolean }[];
};

describe('showcase echo samples', () => {
  it('sfx files exist', () => {
    for (const e of data.sfx) if (!e.coming) for (const f of e.files) expect(existsSync(`public/${f}.mp3`), `${e.id}: ${f}`).toBe(true);
  });
  it('music files exist', () => {
    for (const e of data.music) if (!e.coming) expect(existsSync(`public/${e.file}.mp3`), e.id).toBe(true);
  });
  it('vfx steps use real recipes and styles, inside their duration', () => {
    const recipes = Object.keys(particles.recipes);
    for (const e of data.vfx)
      for (const s of e.steps) {
        for (const r of [s.recipe, s.tick, ...(s.land ?? [])]) if (r) expect(recipes, `${e.id}: ${r}`).toContain(r);
        if (s.style) expect(Object.keys(smear.styles), `${e.id}: ${s.style}`).toContain(s.style);
        expect(s.t ?? 0, e.id).toBeLessThan(e.dur);
      }
  });
});
