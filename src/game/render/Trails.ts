import * as THREE from 'three';
import type { TrailsTuning } from '../../core/content/schema';

/** Most points one tail keeps; at 60 fps a 0.3 s tail needs ~18. */
const MAX_POINTS = 32;
const RING = new THREE.RingGeometry(0.85, 1, 40);

interface Point {
  x: number;
  y: number;
  z: number;
  age: number;
}

/**
 * One glowing tail: a camera-facing ribbon through the last `life` seconds of positions,
 * widest and brightest at the head, tapering to nothing at the tip. Additive, so fading = darkening.
 */
export class Tail {
  readonly mesh: THREE.Mesh;
  private pts: Point[] = [];
  private pos = new Float32Array(MAX_POINTS * 2 * 3);
  private col = new Float32Array(MAX_POINTS * 2 * 3);
  private rgb: THREE.Color;

  constructor(
    color: string,
    private life: number,
    private width: number,
    private opacity: number,
  ) {
    this.rgb = new THREE.Color(color);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < MAX_POINTS - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  get points(): number {
    return this.pts.length;
  }

  /** Ages the tail and, while the thing is alive (`head`), grows it. Returns false once nothing is left to draw. */
  update(dt: number, head: { x: number; y: number; z: number } | null, view: THREE.Vector3): boolean {
    for (const p of this.pts) p.age += dt;
    while (this.pts.length && this.pts[0]!.age >= this.life) this.pts.shift();
    if (head) {
      this.pts.push({ x: head.x, y: head.y, z: head.z, age: 0 });
      if (this.pts.length > MAX_POINTS) this.pts.shift();
    }
    const n = this.pts.length;
    if (n < 2) {
      this.mesh.geometry.setDrawRange(0, 0);
      return head !== null || n > 0;
    }
    const side = new THREE.Vector3();
    const dir = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]!;
      const a = this.pts[Math.max(0, i - 1)]!;
      const b = this.pts[Math.min(n - 1, i + 1)]!;
      dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
      side.crossVectors(dir, view).normalize();
      const f = 1 - p.age / this.life; // 1 at the head, 0 at the tip
      const w = (this.width / 2) * f;
      this.pos.set([p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w], i * 6);
      const k = f * this.opacity;
      this.col.set([this.rgb.r * k, this.rgb.g * k, this.rgb.b * k, this.rgb.r * k, this.rgb.g * k, this.rgb.b * k], i * 6);
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, (n - 1) * 6);
    g.attributes.position!.needsUpdate = true;
    g.attributes.color!.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

interface Pop {
  ring: THREE.Mesh;
  age: number;
}

/**
 * Tails for the sim's projectiles and DNA drops, and the pop where DNA lands on the cell.
 * Tracks things by key: when a key stops being live its tail keeps fading on its own, so a shot's
 * tail doesn't vanish at impact. All numbers come from data/tuning/trails.json.
 */
export class Trails {
  private tails = { projectile: new Map<object, Tail>(), dna: new Map<object, Tail>() };
  private dying: Tail[] = [];
  private pops: Pop[] = [];
  private view = new THREE.Vector3();

  constructor(
    private scene: THREE.Scene,
    private tuning: () => TrailsTuning,
  ) {}

  /** Live tails plus ones still fading. */
  get count(): number {
    return this.tails.projectile.size + this.tails.dna.size + this.dying.length;
  }

  /** `things` are everything of that kind alive this frame. A new one starts a tail, a gone one lets its tail fade out. */
  track(kind: 'projectile' | 'dna', things: Iterable<{ x: number; y: number; z: number; size?: number; color?: string; trailLife?: number; trailWidth?: number }>, dt: number, camera: THREE.Camera): void {
    const t = this.tuning();
    const tails = this.tails[kind];
    camera.getWorldDirection(this.view);
    const live = new Set<object>();
    for (const th of things) {
      live.add(th);
      let tail = tails.get(th);
      if (!tail) {
        const look = kind === 'projectile' ? t.projectile : t.dna;
        const color = kind === 'projectile' ? (th.color ?? t.projectile.fallbackColor) : (th.color ?? t.dna.color);
        const width = (kind === 'projectile' ? look.width * (th.size ?? 0.2) * 2 : look.width) * (th.trailWidth ?? 1);
        tail = new Tail(color, look.life * (th.trailLife ?? 1), width, look.opacity);
        this.scene.add(tail.mesh);
        tails.set(th, tail);
      }
      tail.update(dt, th, this.view);
    }
    for (const [key, tail] of tails) {
      if (live.has(key)) continue;
      tails.delete(key);
      this.dying.push(tail);
    }
  }

  /** The ring where DNA lands on the cell. */
  land(at: { x: number; y: number; z: number }): void {
    const l = this.tuning().land;
    const ring = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ color: l.color, transparent: true, opacity: l.opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, at.y + 0.1, at.z);
    ring.scale.setScalar(0.01);
    this.scene.add(ring);
    this.pops.push({ ring, age: 0 });
  }

  /** Ages the tails that lost their owner and the pops. Call once per frame, after track(). */
  update(dt: number): void {
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const tail = this.dying[i]!;
      if (tail.update(dt, null, this.view)) continue;
      this.scene.remove(tail.mesh);
      tail.dispose();
      this.dying.splice(i, 1);
    }
    const l = this.tuning().land;
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i]!;
      p.age += dt;
      const f = Math.min(1, p.age / l.time);
      p.ring.scale.setScalar(Math.max(0.01, l.radius * (1 - (1 - f) ** 2)));
      (p.ring.material as THREE.MeshBasicMaterial).opacity = l.opacity * (1 - f);
      if (f < 1) continue;
      this.scene.remove(p.ring);
      (p.ring.material as THREE.Material).dispose();
      this.pops.splice(i, 1);
    }
  }
}
