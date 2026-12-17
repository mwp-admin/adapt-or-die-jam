import { describe, expect, it } from 'vitest';
import { missingBehaviours, type SkillAction } from '../../core';
import { CONTENT, makeBody } from '../testkit';

describe('charge tag (charged_slam)', () => {
  const start = () => {
    const b = makeBody();
    b.run(0.1);
    b.rb.position.y = 6; // in the air, as airHold would start it
    b.cast('charged_slam');
    return b;
  };
  const vars = (b: ReturnType<typeof start>) => (b.ac.current as SkillAction).vars;

  it('fills vars.charge at the data rate and stops at 1', () => {
    const b = start();
    b.run(0.5);
    expect(vars(b).charge).toBeCloseTo(0.3, 1);
    b.run(1.5);
    expect(vars(b).charge).toBe(1);
  });

  it('emits chargeFull once', () => {
    const b = start();
    let full = 0;
    b.ch.events.on('chargeFull', () => full++);
    b.run(2.5);
    expect(full).toBe(1);
  });

  it('release past min moves on to the fall; the slam reads the charge', () => {
    const b = start();
    b.run(0.8);
    (b.ac.current as SkillAction).signal('release');
    b.run(0.05);
    expect(b.events).toContain('charged_slam');
    b.run(2);
    expect(b.ac.current).toBeNull();
    expect(b.fx.vfx).toContain('shockwave');
  });

  it('release under min cancels the whole skill: no fall, no slam', () => {
    const b = start();
    b.run(0.05); // 0.03 < min 0.05
    (b.ac.current as SkillAction).signal('release');
    b.run(0.1);
    expect(b.ac.current).toBeNull();
    expect(b.fx.vfx).not.toContain('shockwave');
    expect(b.rb.position.y).toBeGreaterThan(5);
  });
});

describe('every tag with data has a behaviour', () => {
  it('shipped data passes the boot check with the game registry', () => {
    const { registry } = makeBody();
    expect(missingBehaviours(CONTENT, registry.tags.keys())).toEqual([]);
  });

  it('flags a behaviour tag nobody registered', () => {
    expect(missingBehaviours(CONTENT, ['velocity', 'lunge'])).toEqual([
      expect.stringContaining('skill charged_slam'),
    ]);
  });
});
