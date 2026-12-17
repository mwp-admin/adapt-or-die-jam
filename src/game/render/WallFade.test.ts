import { describe, expect, it } from 'vitest';
import { wallOpacity } from './WallFade';

const T = { distance: 6, opacity: 0.2, sharpness: 12 };
const cam = { x: Math.SQRT1_2, z: Math.SQRT1_2 }; // camera on the +x +z side
const wallPlusX = { pos: [16.5, 1, 0] as const, size: [1, 2, 32] as const };
const wallMinusX = { pos: [-16.5, 1, 0] as const, size: [1, 2, 32] as const };

describe('wallOpacity', () => {
  it('fades a camera-side wall when the player is near it', () => {
    expect(wallOpacity(wallPlusX, { x: 15.5, z: -15.5 }, cam, T)).toBe(0.2);
  });
  it('keeps a camera-side wall solid when the player is far from it', () => {
    expect(wallOpacity(wallPlusX, { x: 0, z: 0 }, cam, T)).toBe(1);
  });
  it('never fades a wall behind the player, even when close', () => {
    expect(wallOpacity(wallMinusX, { x: -15.5, z: 0 }, cam, T)).toBe(1);
  });
});
