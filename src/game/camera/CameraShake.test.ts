import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraShake } from './CameraShake';

const run = (s: CameraShake, seconds: number, out = new Vector3()) => {
  let peak = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    s.update(1 / 60, out);
    peak = Math.max(peak, out.length());
  }
  return peak;
};

describe('CameraShake', () => {
  it('is still until something shakes it', () => {
    expect(run(new CameraShake(), 1)).toBe(0);
  });

  it('shakes with the requested size and dies out to exactly zero', () => {
    const s = new CameraShake(0.35);
    const out = new Vector3();
    s.add(0.4);
    const peak = run(s, 0.1, out);
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThan(0.4 * 1.8);
    run(s, 0.5, out);
    expect(out.length()).toBe(0);
    expect(s.active).toBe(false);
  });

  it('a light hit does not shrink a heavy shake in progress', () => {
    const s = new CameraShake();
    s.add(0.5);
    run(s, 0.05);
    s.add(0.1);
    expect(run(s, 0.05)).toBeGreaterThan(0.1);
  });
});
