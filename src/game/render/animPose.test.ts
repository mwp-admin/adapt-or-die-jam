import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { Animator } from './Animator';
import { buildModel, FALLBACK_MODEL } from './Model';
import { type AnimFrame, mergeDeep, PoseSolver, resolveAnim } from './animPose';

const cfg = CONTENT.tuning.anim;
const REST: AnimFrame = { lx: 0, lz: 0, vy: 0, grounded: true, state: null, radius: 0.5 };
const run = (s: PoseSolver, frame: Partial<AnimFrame>, secs: number, c = cfg) => {
  let p = s.step(0, c, { ...REST, ...frame });
  for (let t = 0; t < secs; t += 1 / 60) p = s.step(1 / 60, c, { ...REST, ...frame });
  return p;
};
const volume = (p: { sx: number; sy: number; sz: number }) => p.sx * p.sy * p.sz;

describe('idle', () => {
  it('breathes and quivers around the rest size, and keeps its volume', () => {
    const s = new PoseSolver(0.3);
    const lo = { sy: 9, sx: 9 };
    const hi = { sy: 0, sx: 0 };
    for (let i = 0; i < 600; i++) {
      const p = s.step(1 / 60, cfg, REST);
      lo.sy = Math.min(lo.sy, p.sy);
      hi.sy = Math.max(hi.sy, p.sy);
      lo.sx = Math.min(lo.sx, p.sx);
      hi.sx = Math.max(hi.sx, p.sx);
      expect(volume(p)).toBeGreaterThan(0.92);
      expect(volume(p)).toBeLessThan(1.08);
    }
    expect(hi.sy - lo.sy).toBeGreaterThan(0.04);
    expect(hi.sx - lo.sx).toBeGreaterThan(0.02);
    expect(hi.sy).toBeLessThan(1.1);
  });
  it('a crowd does not breathe in step', () => {
    const a = new PoseSolver(0.1).step(0.5, cfg, REST);
    const b = new PoseSolver(0.6).step(0.5, cfg, REST);
    expect(a.sy).not.toBeCloseTo(b.sy, 3);
  });
});

describe('move', () => {
  it('leans into the velocity and hops while running', () => {
    const s = new PoseSolver();
    let top = 0;
    let p = run(s, { lz: 1 }, 0.1);
    for (let i = 0; i < 120; i++) {
      p = s.step(1 / 60, cfg, { ...REST, lz: 1 });
      top = Math.max(top, p.y);
    }
    expect(p.rx).toBeGreaterThan(0.2);
    expect(top).toBeGreaterThan(0.02);
    const side = run(new PoseSolver(), { lx: 1 }, 1.5);
    expect(side.rz).toBeLessThan(-0.2);
    expect(run(new PoseSolver(), {}, 1).rx).toBeCloseTo(0, 1);
  });
  it('squashes on starting and stretches on stopping', () => {
    const s = new PoseSolver();
    run(s, {}, 0.5);
    let minStart = 9;
    for (let i = 0; i < 40; i++) minStart = Math.min(minStart, s.step(1 / 60, cfg, { ...REST, lz: Math.min(1, (i + 1) / 8) }).sy);
    let maxStop = 0;
    for (let i = 0; i < 20; i++) s.step(1 / 60, cfg, { ...REST, lz: 1 });
    for (let i = 0; i < 12; i++) maxStop = Math.max(maxStop, s.step(1 / 60, cfg, { ...REST, lz: Math.max(0, 1 - (i + 1) / 6) }).sy);
    expect(minStart).toBeLessThan(0.95);
    expect(maxStop).toBeGreaterThan(1.03);
  });
  it('stretches tall in the air and squashes on landing, harder from a long fall', () => {
    const air = run(new PoseSolver(), { grounded: false, vy: 12 }, 0.3);
    expect(air.sy).toBeGreaterThan(1.15);
    const landing = (vy: number) => {
      const s = new PoseSolver();
      run(s, { grounded: false, vy }, 0.2);
      let low = 9;
      for (let i = 0; i < 20; i++) low = Math.min(low, s.step(1 / 60, cfg, { ...REST, grounded: true }).sy);
      return low;
    };
    expect(landing(-10)).toBeLessThan(0.95);
    expect(landing(-20)).toBeLessThan(landing(-5));
  });
});

describe('attacks', () => {
  const state = (name: string, progress: number) => ({ state: { name, progress } });
  it('squashes back and builds during the wind-up, then stretches on the strike and settles', () => {
    const s = new PoseSolver();
    const early = run(s, state('tell', 0.2), 0.1);
    const late = run(s, state('tell', 1), 0.4);
    expect(late.sz).toBeLessThan(early.sz);
    expect(late.sz).toBeLessThan(0.85);
    expect(late.z).toBeLessThan(0); // pulled back
    expect(s.poseName).toBe('anticipate');
    const hit = run(s, state('bite', 0.2), 0.12);
    expect(hit.sz).toBeGreaterThan(1.25);
    expect(hit.z).toBeGreaterThan(0);
    const after = run(s, state('recover', 0.5), 0.1);
    expect(after.sz).toBeLessThan(hit.sz);
    expect(Math.abs(run(s, {}, 1.5).sz - 1)).toBeLessThan(0.08);
  });
  it('a state names its own pose; unknown states do nothing', () => {
    const s = new PoseSolver();
    run(s, { state: { name: 'swell', anim: 'burst', progress: 0.5 } }, 0.5);
    expect(s.poseName).toBe('burst');
    run(s, { state: { name: 'mystery', progress: 0.5 } }, 0.1);
    expect(s.poseName).toBeNull();
  });
  it('the dash stretches along the path and a death inflates', () => {
    expect(run(new PoseSolver(), { state: { name: 'dash', progress: 0.5 } }, 0.15).sz).toBeGreaterThan(1.3);
    const inflate = run(new PoseSolver(), { state: { name: 'inflate', progress: 1 } }, 0.5);
    expect(inflate.sx).toBeGreaterThan(1.3);
    expect(inflate.sy).toBeGreaterThan(1.3);
  });
  it('the slam dives tall then flattens', () => {
    expect(run(new PoseSolver(), { state: { name: 'fall', progress: 0.5 } }, 0.3).sy).toBeGreaterThan(1.2);
    expect(run(new PoseSolver(), { state: { name: 'impact', progress: 0.1 } }, 0.15).sy).toBeLessThan(0.7);
  });
});

describe('hurt', () => {
  it('jiggles then comes to rest', () => {
    const s = new PoseSolver();
    run(s, {}, 0.5);
    s.hit(cfg, 1, 0);
    let swing = 0;
    for (let i = 0; i < 20; i++) swing = Math.max(swing, Math.abs(s.step(1 / 60, cfg, REST).sx - 1));
    expect(swing).toBeGreaterThan(0.06);
    const late = run(s, {}, 2);
    expect(Math.abs(late.sx - 1)).toBeLessThan(0.07);
  });
});

describe('overrides', () => {
  it('merge key by key and are checked', () => {
    expect(mergeDeep({ a: { b: 1, c: 2 }, d: [1] }, { a: { b: 5 }, d: [2, 3] })).toEqual({ a: { b: 5, c: 2 }, d: [2, 3] });
    const heavy = resolveAnim(cfg, { amount: 0.5, poses: { strike: { stretch: 0.1 } } });
    expect(heavy.poses.strike!.stretch).toBe(0.1);
    expect(heavy.poses.strike!.lift).toBe(cfg.poses.strike!.lift);
    expect(resolveAnim(cfg, { amount: 0.5 })).toBe(resolveAnim(cfg, { amount: 0.5 }));
    expect(() => resolveAnim(cfg, { amoutn: 1 })).toThrow(/model\.anim/);
  });
  it('a smaller amount moves less', () => {
    const big = run(new PoseSolver(), { state: { name: 'bite', progress: 0.5 } }, 0.2);
    const small = run(new PoseSolver(), { state: { name: 'bite', progress: 0.5 } }, 0.2, resolveAnim(cfg, { amount: 0.4 }));
    expect(small.sz - 1).toBeCloseTo((big.sz - 1) * 0.4, 1);
  });
  it('every character animates with its own override', () => {
    for (const def of CONTENT.characters.values()) expect(() => resolveAnim(cfg, def.model?.anim)).not.toThrow();
  });
  it('every skill state that names a pose names a real one', () => {
    for (const skill of CONTENT.skills.values()) for (const st of skill.states) if (st.anim) expect(cfg.poses[st.anim], `${skill.id}/${st.name}`).toBeDefined();
    for (const [state, pose] of Object.entries(cfg.states)) expect(cfg.poses[pose], state).toBeDefined();
  });
});

describe('Animator', () => {
  const make = () => {
    const view = new THREE.Group();
    const body = new THREE.Group();
    const tails = [0, 1].map((i) => Object.assign(new THREE.Object3D(), { name: `cilia_${i}` }));
    const tail = Object.assign(new THREE.Object3D(), { name: 'tail' });
    const nucleus = Object.assign(new THREE.Object3D(), { name: 'nucleus' });
    nucleus.position.set(0, 0.5, 0.4);
    body.add(tail, nucleus, ...tails);
    const a = new Animator(view, body, () => cfg, undefined, 0.5, 4, 0.2);
    a.bindNodes();
    return { a, view, body, tail, tails, nucleus };
  };
  const src = { facing: 0, vx: 0, vy: 0, vz: 0, grounded: true, state: null };
  it('puts the body under a root under the view', () => {
    const { a, view, body } = make();
    expect(body.parent).toBe(a.root);
    expect(a.root.parent).toBe(view);
  });
  it('procedural false keeps the root upright and unscaled, even sprinting into a swing', () => {
    const view = new THREE.Group();
    const a = new Animator(view, new THREE.Group(), () => cfg, { procedural: false }, 0.5, 4, 0.2);
    for (let i = 0; i < 90; i++) {
      a.update(1 / 60, { ...src, vx: 8, vz: 3, state: { name: i > 40 ? 'strike' : 'windup', progress: 0.5 } });
      expect(a.root.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
      expect(a.root.scale.toArray()).toEqual([1, 1, 1]);
      expect(a.root.position.toArray()).toEqual([0, 0, 0]);
    }
  });
  it('the player knight is upright (no procedural pose) and has a rim', () => {
    const def = CONTENT.characters.get('player')!;
    expect(resolveAnim(cfg, def.model?.anim).procedural).toBe(false);
    expect(def.model?.glb?.rim).toBeDefined();
  });
  it('wiggles named nodes by their rule, offset by index, and leaves others alone', () => {
    const { a, tail, tails, nucleus } = make();
    let tailSwing = 0;
    let drift = 0;
    for (let i = 0; i < 120; i++) {
      a.update(1 / 60, src);
      tailSwing = Math.max(tailSwing, Math.abs(tail.rotation.y));
      drift = Math.max(drift, nucleus.position.distanceTo(new THREE.Vector3(0, 0.5, 0.4)));
    }
    expect(tailSwing).toBeGreaterThan(0.3);
    expect(drift).toBeGreaterThan(0.01);
    expect(drift).toBeLessThan(0.1);
    expect(tails[0]!.rotation.x).not.toBeCloseTo(tails[1]!.rotation.x, 2);
    expect(tail.rotation.x).toBe(0);
  });
  it('wags harder while moving', () => {
    const swing = (vz: number) => {
      const { a, tail } = make();
      let m = 0;
      for (let i = 0; i < 240; i++) {
        a.update(1 / 60, { ...src, vz });
        m = Math.max(m, Math.abs(tail.rotation.y));
      }
      return m;
    };
    expect(swing(4)).toBeGreaterThan(swing(0) * 1.4);
  });
  it('reads velocity in the body frame: facing +x, moving +x is moving forward', () => {
    const { a } = make();
    for (let i = 0; i < 60; i++) a.update(1 / 60, { ...src, facing: Math.PI / 2, vx: 4 });
    expect(a.root.rotation.x).toBeGreaterThan(0.2);
    expect(Math.abs(a.root.rotation.z)).toBeLessThan(0.1);
  });
  it('a dead body in hitstop does not move', () => {
    const { a } = make();
    a.update(0.5, src);
    const s = a.root.scale.y;
    a.update(0, src);
    expect(a.root.scale.y).toBeCloseTo(s, 6);
  });
});

describe('real models', () => {
  it('every named node a character model builds has a wiggle rule', () => {
    for (const def of CONTENT.characters.values()) {
      const view = new THREE.Group();
      const body = new THREE.Group();
      const a = new Animator(view, body, () => cfg, def.model?.anim, 0.5, 4, 0.5);
      buildModel(def.model ?? FALLBACK_MODEL, 0.5, 1, body);
      a.bindNodes();
      const named: string[] = [];
      body.traverse((o) => /^(tail|cilia|tentacle|nucleus|pseudopod|pore|bubble)(_\d+)?$/.test(o.name) && named.push(o.name));
      expect(a.wiggling, def.id).toBe(named.length);
      const unknown: string[] = [];
      body.traverse((o) => o.name && !['body', 'shell'].includes(o.name) && !named.includes(o.name) && !/^(cilia|tentacle|bubble)_\d+$/.test(o.name) && unknown.push(o.name));
      expect(unknown, `${def.id}: names with no rule`).toEqual([]);
    }
  });
});

describe('limbs (a body with arm_L/R, leg_L/R, eye_L/R nodes)', () => {
  const still = { facing: 0, vx: 0, vy: 0, vz: 0, grounded: true, state: null };
  const makeBiped = () => {
    const view = new THREE.Group();
    const body = new THREE.Group();
    const node = (name: string) => {
      const o = new THREE.Group();
      o.name = name;
      body.add(o);
      return o;
    };
    const n = { arm_L: node('arm_L'), arm_R: node('arm_R'), leg_L: node('leg_L'), leg_R: node('leg_R'), eye_L: node('eye_L') };
    const a = new Animator(view, body, () => cfg, undefined, 0.5, 8, 0.5);
    a.bindNodes();
    return { a, ...n };
  };
  const swing = (vz: number, state?: AnimFrameState) => {
    const b = makeBiped();
    let lo = 9;
    let hi = -9;
    for (let i = 0; i < 240; i++) {
      b.a.update(1 / 60, { ...still, vz, state: state ?? null });
      lo = Math.min(lo, b.leg_L.rotation.x);
      hi = Math.max(hi, b.leg_L.rotation.x);
    }
    return { ...b, range: hi - lo };
  };
  type AnimFrameState = NonNullable<AnimFrame['state']>;
  it('binds all six named limb nodes', () => {
    expect(makeBiped().a.wiggling).toBe(5);
  });
  it('legs stride only while moving, and opposite legs and arms are half a cycle apart', () => {
    expect(swing(0).range).toBeLessThan(0.01);
    const m = swing(8);
    expect(m.range).toBeGreaterThan(0.6);
    expect(m.leg_L.rotation.x).toBeCloseTo(-m.leg_R.rotation.x, 5);
    expect(m.arm_L.rotation.x).toBeCloseTo(-m.arm_R.rotation.x, 5);
  });
  it('a strike swings the right arm forward and the arm settles back afterwards', () => {
    const b = makeBiped();
    for (let i = 0; i < 60; i++) b.a.update(1 / 60, { ...still, state: { name: 'strike', progress: 0.5 } });
    expect(b.arm_R.rotation.x).toBeLessThan(-1.2);
    for (let i = 0; i < 120; i++) b.a.update(1 / 60, still);
    expect(Math.abs(b.arm_R.rotation.x)).toBeLessThan(0.05);
  });
  it('the eyes blink: shut for a moment, open otherwise', () => {
    const b = makeBiped();
    let shut = 0;
    let open = 0;
    for (let i = 0; i < 60 * 12; i++) {
      b.a.update(1 / 60, still);
      if (b.eye_L.scale.y < 0.5) shut++;
      else open++;
    }
    expect(shut).toBeGreaterThan(5);
    expect(open).toBeGreaterThan(shut * 5);
    expect(Math.min(b.eye_L.scale.y, 1)).toBeGreaterThan(0.05);
  });
});
