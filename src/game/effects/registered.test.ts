import { describe, expect, it } from 'vitest';
import { ContentStore } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';
import { makeRegistry } from '../testkit';

describe('boot check', () => {
  it('every effect type in data/ is registered', () => {
    const { store } = ContentStore.load(readDataDir('src/core/fixtures'));
    const errors = store!.requireEffectTypes(makeRegistry().registry.effects.keys());
    expect(errors).toEqual([]);
  });

  it('names the file and path of an unknown type, and keeps checking on reload', () => {
    const files = readDataDir('src/core/fixtures');
    const { store } = ContentStore.load(files);
    const errors = store!.requireEffectTypes(['swing']);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.message).toMatch(/unknown effect type/);
    expect(store!.reload(files).length).toBeGreaterThan(0);
  });
});
