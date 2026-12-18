import { describe, expect, it } from 'vitest';
import { colliderViewWanted, outlineSegments } from './ColliderOverlay';

describe('collider view', () => {
  it('is wanted with ?dev or ?colliders only', () => {
    expect(colliderViewWanted('?dev')).toBe(true);
    expect(colliderViewWanted('?x=1&colliders')).toBe(true);
    expect(colliderViewWanted('?device=1')).toBe(false);
    expect(colliderViewWanted('')).toBe(false);
  });

  it('outlines a box with 4 segments and a circle with a closed ring', () => {
    expect(outlineSegments([{ x: 0, z: 0, hx: 1, hz: 2 }])).toHaveLength(4 * 4);
    const ring = outlineSegments([], [{ x: 3, z: 4, r: 2 }]);
    expect(ring.length % 4).toBe(0);
    // the last segment ends where the first starts
    expect(ring.at(-2)).toBeCloseTo(ring[0]!);
    expect(ring.at(-1)).toBeCloseTo(ring[1]!);
  });
});
