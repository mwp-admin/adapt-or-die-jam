import { describe, expect, it } from 'vitest';
import { placeIncursions } from './BodyMap';
import { costText, incursionLock, lootText, prettyId, requirementText, statText, unlockInfo } from './format';
import { currentQuest } from './quest';
import { testTown } from './testTown';

describe('format', () => {
  const t = testTown();
  it('names ids and costs from data', () => {
    expect(prettyId('spore_queen')).toBe('Spore Queen');
    expect(costText(t, {})).toBe('Free');
    expect(costText(t, { oxygen: 10, iron: 3 })).toBe('10 Oxygen, 3 Iron');
    expect(requirementText(t, 'bone_forge:2')).toBe('Bone Forge level 2');
    expect(unlockInfo(t, 'weapon:spear').name).toBe('Spear');
    expect(unlockInfo(t, 'secondary:heavy_slam').name).toBe('Heavy Slam');
  });
  it('says which building level opens a closed incursion', () => {
    const t = testTown();
    expect(incursionLock(t, 'lungs')).toBeNull();
    expect(incursionLock(t, 'gut')).toBe('Bloodstream Tree level 1');
  });
  it('writes loot ranges and stat effects', () => {
    expect(lootText(t, { oxygen: [3, 6], iron: [0, 2], calcium: [0, 0] })).toBe('3-6 Oxygen, up to 2 Iron');
    expect(statText('damage', 0.1)).toBe('+10% damage');
    expect(statText('maxHp', 20)).toBe('+20 Max HP');
  });
});

describe('quest line', () => {
  it('walks intro -> map -> forge, then ends', () => {
    const t = testTown();
    expect(currentQuest(t)?.target).toBe('npc');
    t.setFlag('introSeen');
    expect(currentQuest(t)?.target).toBe('tree');
    t.setFlag('mapOpened');
    expect(currentQuest(t)?.target).toBe('bone_forge');
    t.add({ oxygen: 99, iron: 99 });
    t.upgradeBuilding('bone_forge');
    expect(currentQuest(t)).toBeNull();
  });
});

describe('body map placement', () => {
  it('puts every incursion in data on the map; unknown ids take spare slots', () => {
    const t = testTown();
    const placed = placeIncursions(t.meta.incursions.values());
    expect(placed.map((p) => p.inc.id).sort()).toEqual([...t.meta.incursions.keys()].sort());
    // pix's markers must match rex's incursion ids, or the marker silently lands on a spare slot
    const markers = placeIncursions(t.meta.incursions.values(), [], []);
    expect(markers.every((p) => p.x === 0.5)).toBe(true);
    const ids = new Set(placed.map((p) => `${p.x},${p.y}`));
    expect(ids.size).toBe(placed.length);
    const spare = [{ x: 0.1, y: 0.1, note: '' }];
    const extra = placeIncursions([{ ...t.meta.incursions.get('lungs')!, id: 'new_place' }], [], spare);
    expect([extra[0]!.x, extra[0]!.y]).toEqual([0.1, 0.1]);
  });
  it('every real incursion has its own marker in body_map.layout.json', async () => {
    const t = testTown();
    const layout = (await import('../scenes/body_map.layout.json')).default;
    for (const id of t.meta.incursions.keys()) expect(layout.markers.some((m) => m.incursion === id), id).toBe(true);
  });
});
