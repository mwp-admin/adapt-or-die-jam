import { describe, expect, it } from 'vitest';
import { PlayerMover } from './PlayerMover';

const world = { boxes: [{ x: 5, z: 0, hx: 1, hz: 5 }], circles: [], halfX: 20, halfZ: 20 };
const cfg = { speed: 10, accel: 1000, radius: 0.5 };

describe('PlayerMover', () => {
  it('moves right with +x axis and up the screen (-z) with +y axis', () => {
    const m = new PlayerMover(cfg);
    m.reset(0, 0);
    for (let i = 0; i < 30; i++) m.step(1 / 60, { x: 1, y: 1 }, world);
    expect(m.x).toBeGreaterThan(1);
    expect(m.z).toBeLessThan(-1);
  });

  it('is stopped by a box', () => {
    const m = new PlayerMover(cfg);
    m.reset(0, 0);
    for (let i = 0; i < 120; i++) m.step(1 / 60, { x: 1, y: 0 }, world);
    expect(m.x).toBeCloseTo(3.5, 1);
  });

  it('interpolates between the previous and current step', () => {
    const m = new PlayerMover(cfg);
    m.reset(0, 0);
    m.step(1 / 60, { x: 1, y: 0 }, world);
    expect(m.at(0).x).toBe(0);
    expect(m.at(1).x).toBe(m.x);
  });
});
