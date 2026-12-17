import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TUNING } from '../../core/content/schema';
import telegraphJson from '../../../data/tuning/telegraph.json';
import { DATA } from '../ai/aitestkit';
import type { EffectDef } from '../../core/content/schema';
import { TelegraphMark, shapeReach, telegraphShape } from './Telegraph';

const look = TUNING.telegraph.parse(telegraphJson);

describe('telegraphShape', () => {
  it('reads an explicit shape', () => {
    expect(telegraphShape({ shape: 'circle', radius: 3 })).toEqual({ kind: 'circle', radius: 3 });
    expect(telegraphShape({ shape: 'ring', inner: 3.5, outer: 13 })).toEqual({ kind: 'ring', inner: 3.5, outer: 13 });
    expect(telegraphShape({ shape: 'rect', length: 12, width: 2 })).toEqual({ kind: 'rect', length: 12, width: 2 });
    const arc = telegraphShape({ shape: 'arc', radius: 4, arc: 90 });
    expect(arc).toMatchObject({ kind: 'arc', radius: 4 });
    expect((arc as { angle: number }).angle).toBeCloseTo(Math.PI / 2);
  });

  it('falls back to the old fields: width = rect, arc 360 = circle, else arc', () => {
    expect(telegraphShape({ radius: 7, width: 1.8 })).toEqual({ kind: 'rect', length: 7, width: 1.8 });
    expect(telegraphShape({ radius: 2, arc: 360 })).toEqual({ kind: 'circle', radius: 2 });
    expect(telegraphShape({ radius: 3, arc: 120 }).kind).toBe('arc');
    expect(telegraphShape({}).kind).toBe('arc');
  });

  it('a ring keeps a gap, and reaches as far as its outer edge', () => {
    const r = telegraphShape({ shape: 'ring', inner: 20, outer: 5 });
    expect(r.kind === 'ring' && r.inner < r.outer).toBe(true);
    expect(shapeReach(r)).toBe(5);
    expect(shapeReach({ kind: 'rect', length: 12, width: 2 })).toBe(12);
  });
});

describe('TelegraphMark', () => {
  const shapes = {
    arc: telegraphShape({ shape: 'arc', radius: 4, arc: 100 }),
    circle: telegraphShape({ shape: 'circle', radius: 3 }),
    ring: telegraphShape({ shape: 'ring', inner: 3.5, outer: 13 }),
    rect: telegraphShape({ shape: 'rect', length: 12, width: 2 }),
  };

  for (const [name, shape] of Object.entries(shapes)) {
    it(`${name}: grows with the wind-up, pulses, flashes on the strike, disposes`, () => {
      const scene = new THREE.Scene();
      const mark = new TelegraphMark(shape, look, '#ff3030');
      scene.add(mark.holder);
      const [zone, fill, edge, land] = mark.holder.children as THREE.Mesh[];
      const size = (m: THREE.Mesh) => {
        if (name === 'ring') return (m.geometry.drawRange.count === Infinity ? 1e9 : m.geometry.drawRange.count) as number;
        return name === 'rect' ? m.scale.y : m.scale.x;
      };
      mark.update(0.25, 0.1);
      const quarter = size(fill!);
      mark.update(0.75, 0.1);
      expect(size(fill!)).toBeGreaterThan(quarter);
      const seen = new Set<number>();
      for (let i = 0; i < 12; i++) {
        mark.update(0.5, 0.013);
        seen.add((edge!.material as THREE.MeshBasicMaterial).opacity);
      }
      expect(seen.size).toBeGreaterThan(4);
      mark.update(1, 0.01);
      mark.strike();
      expect(zone!.visible || fill!.visible || edge!.visible).toBe(false);
      expect(land!.visible).toBe(true);
      mark.flash(1);
      expect((land!.material as THREE.MeshBasicMaterial).opacity).toBe(0);
      mark.dispose();
      expect(scene.children.length).toBe(0);
    });
  }

  it('a ring fills outward from its inner edge, a band at a time', () => {
    const mark = new TelegraphMark(shapes.ring, look, '#8fe39a');
    const fill = mark.holder.children[1] as THREE.Mesh;
    mark.update(0.5, 0.01);
    const half = fill.geometry.drawRange.count;
    mark.update(1, 0.01);
    expect(fill.geometry.drawRange.count).toBeGreaterThan(half);
    mark.update(0, 0.01);
    expect(fill.geometry.drawRange.count).toBe(0);
    // the zone underneath still shows the whole band from the first frame
    expect((mark.holder.children[0] as THREE.Mesh).geometry.drawRange.count).toBe(Infinity);
  });

  it('every vertex of a ring sits between its inner and outer radius', () => {
    const mark = new TelegraphMark(shapes.ring, look, '#8fe39a');
    const p = (mark.holder.children[0] as THREE.Mesh).geometry.attributes.position!;
    const ri = 3.5 / 13;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i));
      expect(r).toBeGreaterThanOrEqual(ri - 1e-6);
      expect(r).toBeLessThanOrEqual(1 + 1e-6);
    }
  });
});

describe('telegraph data', () => {
  const walk = (list: readonly EffectDef[] | undefined, out: EffectDef[]) => {
    for (const e of list ?? []) {
      if (e.type === 'vfx' && e.vfx === 'telegraph') out.push(e);
      walk(e.onHit, out);
      walk(e.onExpire, out);
      walk(e.onGround, out);
    }
  };
  const all = () => {
    const out: EffectDef[] = [];
    for (const sk of DATA.skills.values()) for (const st of sk.states) walk(st.effects, out);
    return out;
  };

  it('every germ and boss telegraph names its shape and gives that shape its size', () => {
    const tel = all();
    expect(tel.length).toBeGreaterThan(20);
    for (const e of tel) {
      expect(['arc', 'circle', 'ring', 'rect']).toContain(e.shape);
      if (e.shape === 'ring') expect(e.outer).toBeGreaterThan(e.inner as number);
      else if (e.shape === 'rect') expect(e.width).toBeGreaterThan(0);
      else expect(e.radius).toBeGreaterThan(0);
    }
  });

  it('the colossus smash warns of its ring wave as a ring, not a bespoke effect', () => {
    const smash = JSON.stringify(DATA.skills.get('colossus_smash'));
    expect(smash).toContain('"shape":"ring"');
    expect(smash).not.toMatch(/colossus_ring|colossus ring/);
  });
});
