import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TUNING } from '../../core/content/schema';
import smearJson from '../../../data/tuning/smear.json';
import { Smear } from './Smear';

const tuning = TUNING.smear.parse(smearJson);

function setup() {
  const scene = new THREE.Scene();
  return { scene, smear: new Smear(scene, () => tuning) };
}
const at = { x: 0, y: 0, z: 0 };

describe('Smear', () => {
  it('knows the swing looks and not the others', () => {
    const { smear } = setup();
    for (const n of ['arc_left', 'arc_right', 'arc_big']) expect(smear.has(n)).toBe(true);
    expect(smear.has('shockwave')).toBe(false);
  });

  it('the head sweeps across the arc: the first step lights before the last, and the opposite swing runs the other way', () => {
    const { scene, smear } = setup();
    smear.spawn('arc_right', at, 2, 110, 0, '#ffffff');
    smear.update(0.03);
    const col = (scene.children[0] as THREE.Group).children[0] as THREE.Mesh;
    const c = col.geometry.attributes.color!;
    const last = (tuning.base.segments) * 2;
    expect(c.getX(0)).toBeGreaterThan(c.getX(last));
    expect(c.getX(last)).toBe(0);
    const { scene: s2, smear: m2 } = setup();
    m2.spawn('arc_left', at, 2, 110, 0, '#ffffff');
    m2.update(0.03);
    const c2 = ((s2.children[0] as THREE.Group).children[0] as THREE.Mesh).geometry.attributes.color!;
    expect(c2.getX(last)).toBeGreaterThan(c2.getX(0));
  });

  it('the finisher is hotter and lasts longer than a light swing', () => {
    const { scene, smear } = setup();
    smear.spawn('arc_right', at, 2, 110, 0);
    smear.spawn('arc_big', at, 2.4, 160, 0);
    smear.update(tuning.styles.arc_big!.sweep!);
    const peak = (g: THREE.Object3D) => Math.max(...((g.children[0] as THREE.Mesh).geometry.attributes.color!.array as Float32Array));
    expect(peak(scene.children[1]!)).toBeGreaterThan(peak(scene.children[0]!));
    smear.update(tuning.base.life - tuning.styles.arc_big!.sweep!);
    expect(scene.children).toHaveLength(1); // the light swing is gone, the finisher still fading
    smear.update(1);
    expect(scene.children).toHaveLength(0);
  });

  it('a textured style writes ribbon UVs from its sheet row: head on the right edge of the texture, tail trailing to 0', () => {
    const scene = new THREE.Scene();
    const smear = new Smear(scene, () => tuning, { texture: new THREE.Texture() });
    smear.spawn('arc_big', at, 2, 110, 0, '#ffffff');
    smear.update(tuning.styles.arc_big!.sweep! * 0.5);
    const geo = ((scene.children[0] as THREE.Group).children[0] as THREE.Mesh).geometry;
    const uv = geo.attributes.uv!;
    const col = geo.attributes.color!;
    const row = tuning.styles.arc_big!.tex!;
    const vTop = (4 - row) / 4;
    // outer vertices sit at the top of the row, inner at the bottom; both inside the row
    expect(uv.getY(0)).toBeLessThanOrEqual(vTop);
    expect(uv.getY(0)).toBeGreaterThan(uv.getY(1));
    expect(uv.getY(1)).toBeGreaterThanOrEqual((3 - row) / 4);
    // the lit step nearest the head carries the highest u
    let lit = 0;
    for (let i = 0; i <= tuning.base.segments; i++) if (col.getX(i * 2) > 0 && uv.getX(i * 2) >= uv.getX(lit * 2)) lit = i;
    expect(uv.getX(lit * 2)).toBeGreaterThan(0.5);
  });

  it('edge sparks leave the head while it sweeps and stop once it has crossed', () => {
    const scene = new THREE.Scene();
    const emits: string[] = [];
    const smear = new Smear(scene, () => tuning, { particles: { emit: (r) => void emits.push(r) } });
    smear.spawn('arc_right', at, 2, 110, 0);
    smear.update(0.02);
    smear.update(0.02);
    expect(emits.filter((r) => r === 'slash_edge')).toHaveLength(2);
    smear.update(tuning.base.sweep);
    emits.length = 0;
    smear.update(0.02);
    expect(emits).toEqual([]);
  });

  it('a full crescent is lit along its whole length once the sweep has crossed, and throws a spark fountain from each tip once', () => {
    const scene = new THREE.Scene();
    const emits: string[] = [];
    const smear = new Smear(scene, () => tuning, { texture: new THREE.Texture(), particles: { emit: (r) => void emits.push(r) } });
    smear.spawn('arc_right', at, 2, 110, 0, '#7fe7ff');
    const st = tuning.styles.arc_right!;
    expect(st.full).toBe(true);
    smear.update(st.sweep! + 0.01);
    const geo = ((scene.children[0] as THREE.Group).children[0] as THREE.Mesh).geometry;
    const col = geo.attributes.color!;
    const uv = geo.attributes.uv!;
    const n = tuning.base.segments;
    // every step but the last soft stretch is lit, and the texture runs 0 -> 1 along the arc by position
    for (let i = 0; i <= Math.floor(n * 0.85); i++) expect(col.getX(i * 2)).toBeGreaterThan(0);
    expect(uv.getX(0)).toBeCloseTo(0);
    expect(uv.getX(n * 2)).toBeCloseTo(1);
    smear.update(0.01);
    smear.update(0.01);
    expect(emits.filter((r) => r === 'slash_tip')).toHaveLength(2);
  });
});
