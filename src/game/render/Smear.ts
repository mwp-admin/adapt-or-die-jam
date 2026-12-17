import * as THREE from 'three';
import type { SmearTuning } from '../../core/content/schema';

interface Live {
  holder: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  colors: Float32Array;
  rgb: THREE.Color;
  hot: THREE.Color;
  /** seconds since the swing, and its look */
  age: number;
  look: SmearTuning['base'];
  dir: 1 | -1;
}

/**
 * The curved smear of a swing: a band along the real hit sector (same radius and arc) whose bright head
 * sweeps across it, trailing a fading tail, then the whole thing fades. Look per `vfx` name in data/tuning/smear.json.
 * Brightness is painted into vertex colours (additive, so dark = clear); nothing is allocated per frame.
 */
export class Smear {
  private live: Live[] = [];

  constructor(
    private scene: THREE.Scene,
    private tuning: () => SmearTuning,
  ) {}

  /** Does data/tuning/smear.json have a look for this `vfx` name? */
  has(name: string): boolean {
    return name in this.tuning().styles;
  }

  spawn(name: string, at: { x: number; y: number; z: number }, radius: number, arc: number, yaw: number, color?: string): void {
    const t = this.tuning();
    const style = t.styles[name];
    if (!style) return;
    const look = { ...t.base, ...style };
    const { segments } = look;
    const half = THREE.MathUtils.degToRad(Math.min(arc, 360)) / 2;
    // Two vertices per step, outer then inner. s = 0 is the facing (+Z at yaw 0); +s runs toward +X.
    const pos = new Float32Array((segments + 1) * 2 * 3);
    for (let i = 0; i <= segments; i++) {
      const s = -half + (2 * half * i) / segments;
      const sx = Math.sin(s);
      const cz = Math.cos(s);
      pos.set([sx * radius, 0, cz * radius], i * 6);
      pos.set([sx * radius * look.inner, 0, cz * radius * look.inner], i * 6 + 3);
    }
    const index: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const colors = new Float32Array((segments + 1) * 2 * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(index);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const holder = new THREE.Group();
    holder.position.set(at.x, at.y + look.lift, at.z);
    holder.rotation.y = yaw;
    holder.add(mesh);
    this.scene.add(holder);
    const rgb = new THREE.Color(color ?? '#ffffff');
    const hot = new THREE.Color(style.hot ?? '#ffffff');
    const live: Live = { holder, mesh, mat, colors, rgb, hot, age: 0, look, dir: style.dir ?? 1 };
    this.live.push(live);
    this.paint(live);
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i]!;
      l.age += dt;
      if (l.age >= l.look.life) {
        this.scene.remove(l.holder);
        l.mesh.geometry.dispose();
        l.mat.dispose();
        this.live.splice(i, 1);
        continue;
      }
      this.paint(l);
    }
  }

  /** Brightness at each step: 0 ahead of the head, 1 at the head, tapering to 0 `tail` behind it. The head stops at the far edge and the band fades out over the last stretch of life. */
  private paint(l: Live): void {
    const { look, colors } = l;
    const { segments } = look;
    const head = Math.min(1, l.age / look.sweep);
    const fadeFrom = Math.max(look.sweep, look.life * 0.45);
    const fade = l.age < fadeFrom ? 1 : Math.max(0, 1 - (l.age - fadeFrom) / (look.life - fadeFrom));
    for (let i = 0; i <= segments; i++) {
      const u = l.dir === 1 ? i / segments : 1 - i / segments;
      const behind = head - u;
      const lit = behind < 0 ? 0 : Math.max(0, 1 - behind / look.tail);
      const k = lit * lit * fade * look.peak;
      // the head blends to the hot colour: a bright leading edge on a body in the skill's colour
      const h = behind >= 0 && behind < look.tail * 0.25 ? 1 - behind / (look.tail * 0.25) : 0;
      const r = THREE.MathUtils.lerp(l.rgb.r, l.hot.r, h);
      const g = THREE.MathUtils.lerp(l.rgb.g, l.hot.g, h);
      const b = THREE.MathUtils.lerp(l.rgb.b, l.hot.b, h);
      const o = i * 6;
      colors[o] = r * k;
      colors[o + 1] = g * k;
      colors[o + 2] = b * k;
      const kin = k * look.innerDim;
      colors[o + 3] = r * kin;
      colors[o + 4] = g * kin;
      colors[o + 5] = b * kin;
    }
    (l.mesh.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}
