import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planEnv, type SfxManifest } from './envAudio';

const m = JSON.parse(readFileSync('public/sfx.manifest.json', 'utf8')) as SfxManifest;

describe('env audio plan', () => {
  it.skipIf(!m.environments)('every environment resolves to existing music + ambience files', () => {
    for (const env of ['lungs', 'gut', 'marrow']) {
      const p = planEnv(m, env, false, '/');
      for (const l of [p.music, p.ambience]) {
        expect(l, env).toBeDefined();
        expect(readFileSync(`public${l!.url}`).length).toBeGreaterThan(0);
      }
    }
  });
  it.skipIf(!m.environments)('boss swaps the music and keeps the ambience', () => {
    const a = planEnv(m, 'gut', false, '/');
    const b = planEnv(m, 'gut', true, '/');
    expect(b.music!.url).not.toBe(a.music!.url);
    expect(b.ambience).toEqual(a.ambience);
  });
});
