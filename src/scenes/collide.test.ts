import { describe, expect, it } from 'vitest';
import { clampToBounds, pushOutOfBox, pushOutOfCircle } from './collide';

const box = { x: 0, z: 0, hx: 2, hz: 1 };

describe('collide', () => {
  it('leaves a circle that does not touch the box', () => {
    expect(pushOutOfBox({ x: 5, z: 0, r: 0.5 }, box)).toEqual({ x: 5, z: 0 });
  });

  it('pushes an overlapping circle out along the nearest face', () => {
    const p = pushOutOfBox({ x: 2.2, z: 0, r: 0.5 }, box);
    expect(p.x).toBeCloseTo(2.5);
    expect(p.z).toBeCloseTo(0);
  });

  it('pushes a circle whose centre is inside the box out the short way', () => {
    const p = pushOutOfBox({ x: 0, z: 0.5, r: 0.5 }, box);
    expect(p.x).toBe(0);
    expect(p.z).toBeCloseTo(1.5);
  });

  it('pushes out of a round obstacle', () => {
    const p = pushOutOfCircle({ x: 1, z: 0, r: 0.5 }, { x: 0, z: 0, r: 1 });
    expect(p.x).toBeCloseTo(1.5);
  });

  it('keeps the player inside the town bounds', () => {
    expect(clampToBounds({ x: 99, z: -99, r: 0.5 }, 24, 18)).toEqual({ x: 23.5, z: -17.5 });
  });
});
