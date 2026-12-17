import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cameraOffset, cameraRelative } from './camera/IsoCamera';
import { FixedLoop } from '../app/FixedLoop';
import { DT, makeBody } from './testkit';

/** Keeps an action running so the controller's leaked-override safety net stays out of a hand-pushed override. */
function holdAction(t: ReturnType<typeof makeBody>): () => void {
  let done = false;
  t.ac.tryStart({
    id: 'hold',
    priority: 1,
    interruptible: false,
    get done() {
      return done;
    },
    start() {},
    update() {},
    end() {},
  });
  return () => {
    done = true;
  };
}

describe('MoverComponent', () => {
  it('reaches moveSpeed from the character stats, then stops', () => {
    const t = makeBody();
    const { moveSpeed, accel } = t.rb.stats;
    t.input.setMove(t.v2(1, 0));
    t.run(moveSpeed / accel + 2 * DT);
    expect(t.hspeed()).toBeCloseTo(moveSpeed, 5);
    t.input.setMove(t.v2(0, 0));
    t.run(moveSpeed / t.rb.stats.decel + 2 * DT);
    expect(t.hspeed()).toBe(0);
  });

  it('has less control in the air (airControl)', () => {
    const ground = makeBody();
    const air = makeBody(undefined, new Vector3(0, 20, 0));
    for (const t of [ground, air]) {
      t.run(DT); // settle: a fresh body has not touched the floor yet
      t.input.setMove(t.v2(1, 0));
      t.run(0.05);
    }
    expect(air.hspeed()).toBeCloseTo(ground.hspeed() * air.rb.stats.airControl, 5);
  });

  it('leaves velocity alone at steer 0, and the override pops back', () => {
    const t = makeBody();
    t.run(0.1);
    const hold = holdAction(t);
    const release = t.ch.overrides.push(t.mover, { steer: 0 });
    t.rb.velocity.set(5, 0, 0);
    t.input.setMove(t.v2(-1, 0));
    t.run(DT);
    expect(t.rb.velocity.x).toBe(5);
    release();
    hold();
    expect(t.mover.steer).toBe(1);
  });

  it('turns the body toward aim, and holds still on lock', () => {
    const t = makeBody();
    t.input.setAim(t.v2(1, 0));
    t.run(0.2);
    expect(t.mover.facingAngle).toBeCloseTo(Math.PI / 2, 5);
    const hold = holdAction(t);
    const release = t.ch.overrides.push(t.mover, { face: 'lock' });
    t.input.setAim(t.v2(-1, 0));
    t.run(0.2);
    expect(t.mover.facingAngle).toBeCloseTo(Math.PI / 2, 5);
    release();
    hold();
  });
});

describe('camera', () => {
  it('maps screen up to "away from the camera" for any yaw', () => {
    const out = new Vector2();
    cameraRelative(0, 1, 0, out);
    expect(out.x).toBeCloseTo(0);
    expect(out.y).toBeCloseTo(-1);
    cameraRelative(1, 0, 0, out);
    expect(out.x).toBeCloseTo(1);
    const yaw = Math.PI / 4;
    const off = cameraOffset(55, 45, 1);
    cameraRelative(0, 1, yaw, out);
    // forward is opposite the camera's horizontal offset
    expect(out.x * off.x + out.y * off.z).toBeLessThan(0);
    expect(Math.abs(out.x * off.z - out.y * off.x)).toBeLessThan(1e-9);
  });

  it('screen right moves +X at the default 45° yaw (smoke test presses D)', () => {
    const out = cameraRelative(1, 0, Math.PI / 4, new Vector2());
    expect(out.x).toBeGreaterThan(0.5);
  });

  it('sits at the configured pitch and distance', () => {
    const off = cameraOffset(55, 45, 22);
    expect(off.length()).toBeCloseTo(22);
    expect(off.y).toBeCloseTo(22 * Math.sin((55 * Math.PI) / 180));
  });
});

describe('AIInput', () => {
  it('reports down/up for exactly one tick', () => {
    const t = makeBody();
    t.input.press('primary');
    t.run(DT);
    expect(t.input.down('primary')).toBe(true);
    t.run(DT);
    expect(t.input.down('primary')).toBe(false);
    expect(t.input.held('primary')).toBe(true);
    t.input.release('primary');
    t.run(DT);
    expect(t.input.up('primary')).toBe(true);
    t.run(DT);
    expect(t.input.up('primary')).toBe(false);
  });

  it('a tap within one tick is both down and up', () => {
    const t = makeBody();
    t.input.tap('special');
    t.run(DT);
    expect(t.input.down('special')).toBe(true);
    expect(t.input.up('special')).toBe(true);
    expect(t.input.held('special')).toBe(false);
  });
});

describe('FixedLoop', () => {
  it('steps at a fixed rate and returns the interpolation alpha', () => {
    let steps = 0;
    const loop = new FixedLoop(60, () => steps++);
    const alpha = loop.advance(2.5 / 60);
    expect(steps).toBe(2);
    expect(alpha).toBeCloseTo(0.5);
  });

  it('caps steps after a stall instead of spiralling', () => {
    let steps = 0;
    const loop = new FixedLoop(60, () => steps++, 5);
    loop.advance(3);
    expect(steps).toBe(5);
    loop.advance(0);
    expect(steps).toBe(6);
  });
});
