import { describe, expect, it } from 'vitest';
import { loadContent } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { SECONDARY_HOLD_TIME, withLoadout } from './loadout';

const files = readDataDir('data') as Record<string, Record<string, unknown>>;
const { content, errors } = loadContent({ ...readDataDir('src/core/fixtures'), ...files });
const player = content!.characters.get('player')!;
const weapons = Object.entries(files).filter(([p]) => p.includes('meta/weapons/')).map(([, w]) => w as never as Parameters<typeof withLoadout>[1] & { id: string });

describe('loadout', () => {
  it('data loads', () => expect(errors).toEqual([]));
  it('every weapon builds slots whose skills exist', () => {
    expect(weapons.length).toBeGreaterThanOrEqual(3);
    for (const w of weapons) {
      const def = withLoadout(player, w, 'engulf');
      const ids = Object.values(def.slots).flatMap((s) => [...(s.tap ?? []), ...(s.hold ? [s.hold] : [])]);
      for (const id of ids) expect(content!.skills.has(id), `${w.id}: ${id}`).toBe(true);
    }
  });
  it('maps primary, secondary and special; keeps dash; Q starts empty', () => {
    const sword = weapons.find((w) => w.id === 'sword')!;
    const def = withLoadout(player, sword);
    expect(def.slots.primary!.tap).toEqual(['sword_1', 'sword_2', 'sword_3']);
    expect(def.slots.secondary).toMatchObject({ tap: ['heavy_slam'], hold: 'heavy_slam_charged', holdTime: SECONDARY_HOLD_TIME });
    expect(def.slots.special).toBeUndefined();
    expect(def.slots.dash).toEqual(player.slots.dash);
    expect(withLoadout(player, sword, 'cytokine_burst').slots.special!.tap).toEqual(['cytokine_burst']);
  });
  it('does not touch the character file it was given', () => {
    const before = JSON.stringify(player);
    withLoadout(player, weapons[0]!, 'engulf');
    expect(JSON.stringify(player)).toBe(before);
  });
});
