import * as THREE from 'three';
import type { GroundAoeLookDef, GroundAoeTuning } from '../../core/content/schema';
import type { Particles } from './Particles';

const FLOOR_LIFT = 0.04;
const CHUNK = new THREE.IcosahedronGeometry(1, 0);
const QUAD = new THREE.PlaneGeometry(2, 2);
const GRAVITY = 26;
/** Crack textures kept and reused (variety without painting one per slam). */
const VARIANTS = 4;
const TEX_SIZE = 512;

/** What a slam looks like: the base with the cue's overrides on top (data/tuning/groundaoe.json). */
export function groundAoeLook(tuning: GroundAoeTuning, cue: string): GroundAoeLookDef | null {
  const over = tuning.cues[cue];
  if (!over) return null;
  return {
    ...tuning.base,
    ...over,
    crack: { ...tuning.base.crack, ...(over.crack ?? {}) },
    debris: { ...tuning.base.debris, ...(over.debris ?? {}) },
  } as GroundAoeLookDef;
}

/**
 * Cracks spreading out from the middle of the texture, like a smashed floor: a few jagged main cracks (thick at the middle, tapering to
 * a point), at most one fork on each, a gold glow bleeding out of them and a white-hot core. No dark outline. All inside the texture's
 * reach, so the slam's ring carries the edge. Seeded, so the same variant always looks the same.
 */
export function crackTexture(look: GroundAoeLookDef['crack'], glow: string, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = TEX_SIZE;
  const g = c.getContext('2d')!;
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const mid = TEX_SIZE / 2;
  const reach = mid * 0.94;

  if (look.scorch > 0) {
    const fill = g.createRadialGradient(mid, mid, 0, mid, mid, reach * 0.8);
    fill.addColorStop(0, `rgba(12,8,6,${look.scorch})`);
    fill.addColorStop(0.7, `rgba(12,8,6,${look.scorch * 0.5})`);
    fill.addColorStop(1, 'rgba(12,8,6,0)');
    g.fillStyle = fill;
    g.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  }

  // every crack is a jagged run of points (short straight runs, sharp kinks) with the width at its start; a main crack may fork once
  type Pt = [number, number];
  const cracks: { pts: Pt[]; w: number }[] = [];
  const bent = look.bends !== undefined;
  const run = (x: number, y: number, angle: number, length: number, w: number, fork: boolean): void => {
    const pts: Pt[] = [[x, y]];
    // `bends` set: that many kinks, each a clear turn between straight runs; unset: many small kinks
    const steps = bent ? look.bends! + 1 : Math.max(4, Math.round(length / 20));
    const forkAt = !fork ? -1 : bent ? 1 + Math.floor(rnd() * Math.max(1, steps - 1)) : 2 + Math.floor(rnd() * Math.max(1, steps - 4));
    let a = angle;
    for (let i = 1; i <= steps; i++) {
      if (!bent) a += (rnd() - 0.5) * 0.6;
      else if (i > 1) a += (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.3);
      x += Math.cos(a) * (length / steps);
      y += Math.sin(a) * (length / steps);
      pts.push([x, y]);
      if (i === forkAt) run(x, y, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.35), length * (0.3 + rnd() * 0.2), w * 0.55 * (1 - i / steps), false);
    }
    cracks.push({ pts, w });
  };
  const jitter = rnd() * Math.PI * 2;
  for (let i = 0; i < look.rays; i++) {
    const a = jitter + ((i + (rnd() - 0.5) * 0.5) / look.rays) * Math.PI * 2;
    const share = 0.7 + rnd() * 0.3;
    run(mid, mid, a, reach * share, look.width, share >= (look.forkMin ?? 0));
  }

  // each crack is one filled shape: wide at the start, narrowing to a point at the tip
  const shape = (widthMul: number): void => {
    for (const { pts, w } of cracks) {
      const n = pts.length;
      const left: Pt[] = [];
      const right: Pt[] = [];
      for (let i = 0; i < n; i++) {
        const p0 = pts[Math.max(0, i - 1)]!;
        const p1 = pts[Math.min(n - 1, i + 1)]!;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const len = Math.hypot(dx, dy) || 1;
        const half = (w * widthMul * (1 - i / (n - 1)) ** 0.85) / 2;
        left.push([pts[i]![0] - (dy / len) * half, pts[i]![1] + (dx / len) * half]);
        right.push([pts[i]![0] + (dy / len) * half, pts[i]![1] - (dx / len) * half]);
      }
      g.beginPath();
      g.moveTo(left[0]![0], left[0]![1]);
      for (let i = 1; i < n; i++) g.lineTo(left[i]![0], left[i]![1]);
      for (let i = n - 1; i >= 0; i--) g.lineTo(right[i]![0], right[i]![1]);
      g.closePath();
      g.fill();
    }
  };
  g.fillStyle = glow;
  g.shadowColor = glow;
  g.shadowBlur = 14;
  g.globalAlpha = 0.55;
  shape(2.6); // the glow bleeding out of the crack
  g.shadowBlur = 0;
  g.globalAlpha = 1;
  g.fillStyle = glow;
  shape(1.5); // molten edge
  g.fillStyle = look.color === '$' ? '#ffffff' : look.color;
  shape(0.8); // white-hot core
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Slam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  grow: number;
  hold: number;
  fade: number;
  size: number;
}

interface Chunk {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  base: THREE.Vector3;
  floor: number;
}

/**
 * The ground slam: a crack decal that shoots out over the floor, the shockwave ring and a roll of dust (particle recipes), and chunks of
 * floor thrown up that bounce and shrink. Which strikes are ground slams, and how each looks, is data (data/tuning/groundaoe.json `cues`,
 * keyed by the strike's `vfx` name); the same radius the strike hits with sizes all of it.
 */
export class GroundAoe {
  private slams: Slam[] = [];
  private chunks: Chunk[] = [];
  private readonly textures = new Map<string, THREE.CanvasTexture[]>();
  private variant = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tuning: () => GroundAoeTuning,
    private readonly particles?: Pick<Particles, 'emit'>,
    /** camera shake (amount), for a cue that asks for its own */
    private readonly shake?: (amount: number) => void,
    private readonly lowfx = false,
  ) {}

  /** Is this strike vfx a ground slam? */
  has(cue: string): boolean {
    return cue in this.tuning().cues;
  }

  /** Live decals and chunks (tests). */
  get count(): number {
    return this.slams.length + this.chunks.length;
  }

  /** Slam at `at` with the strike's `radius`; `color` is the strike's colour. */
  play(cue: string, at: { x: number; y: number; z: number }, radius: number, color?: string): void {
    const look = groundAoeLook(this.tuning(), cue);
    if (!look) return;
    const tint = color ?? '#ffffff';
    const glow = look.crack.glow === '$' ? tint : look.crack.glow;

    if (radius >= (look.crack.minRadius ?? 0)) this.crack(cue, look, glow, at, radius);

    // ring + dust (recipes), the strike's colour on the ring
    if (look.ring) this.particles?.emit(look.ring, { x: at.x, y: at.y, z: at.z }, { color: tint, scale: Math.max(0.8, radius / 2.2) });
    if (look.dust) this.particles?.emit(look.dust, { x: at.x, y: at.y, z: at.z }, { scale: Math.max(0.8, radius / 2.6) });
    if (look.shake > 0) this.shake?.(look.shake);

    // chunks of floor
    const n = Math.round((look.debris.base + look.debris.perMetre * radius) * (this.lowfx ? 0.5 : 1));
    const stone = new THREE.Color(look.debris.color).lerp(new THREE.Color(tint), 0.12);
    for (let i = 0; i < n; i++) {
      const cm = new THREE.MeshStandardMaterial({ color: stone.clone().multiplyScalar(0.75 + Math.random() * 0.5), roughness: 0.9, flatShading: true });
      const m = new THREE.Mesh(CHUNK, cm);
      const size = look.debris.size * (0.6 + Math.random() * 0.9);
      m.scale.set(size * (0.8 + Math.random() * 0.5), size * (0.5 + Math.random() * 0.4), size * (0.8 + Math.random() * 0.5));
      const a = Math.random() * Math.PI * 2;
      const d = radius * (0.1 + Math.random() * 0.7);
      m.position.set(at.x + Math.cos(a) * d, at.y + 0.1, at.z + Math.sin(a) * d);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(m);
      const out = look.debris.speed * (0.25 + Math.random() * 0.5);
      this.chunks.push({
        mesh: m,
        mat: cm,
        v: new THREE.Vector3(Math.cos(a) * out, look.debris.speed * (0.45 + Math.random() * 0.8), Math.sin(a) * out),
        spin: new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18),
        age: 0,
        life: look.debris.life * (0.7 + Math.random() * 0.5),
        size,
        base: m.scale.clone(),
        floor: at.y,
      });
    }
  }

  /** The crack decal: one of a few painted variants per colour, spun at random so they never repeat. */
  private crack(cue: string, look: GroundAoeLookDef, glow: string, at: { x: number; y: number; z: number }, radius: number): void {
    const key = `${cue}|${glow}|${look.crack.rays}|${look.crack.width}`;
    let set = this.textures.get(key);
    if (!set) this.textures.set(key, (set = Array.from({ length: VARIANTS }, (_, i) => crackTexture(look.crack, glow, i + 1))));
    const tex = set[this.variant++ % VARIANTS]!;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const mesh = new THREE.Mesh(QUAD, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(at.x, at.y + FLOOR_LIFT, at.z);
    mesh.scale.setScalar(0.01);
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    this.slams.push({ mesh, mat, age: 0, grow: look.crack.grow, hold: look.crack.hold, fade: look.crack.fade, size: radius * look.crack.reach });
  }

  update(dt: number): void {
    for (let i = this.slams.length - 1; i >= 0; i--) {
      const s = this.slams[i]!;
      s.age += dt;
      const t = Math.min(1, s.age / s.grow);
      s.mesh.scale.setScalar(Math.max(0.01, s.size * (1 - (1 - t) ** 4)));
      const left = s.grow + s.hold + s.fade - s.age;
      s.mat.opacity = Math.max(0, Math.min(1, left / s.fade));
      if (left <= 0) {
        this.scene.remove(s.mesh);
        s.mat.dispose();
        this.slams.splice(i, 1);
      }
    }
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i]!;
      c.age += dt;
      c.v.y -= GRAVITY * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      const rest = c.floor + c.size * 0.5;
      if (c.mesh.position.y < rest) {
        c.mesh.position.y = rest;
        if (c.v.y < -2) c.v.y = -c.v.y * 0.3;
        else c.v.y = 0;
        c.v.x *= 0.6;
        c.v.z *= 0.6;
        c.spin.multiplyScalar(0.6);
      }
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      const t = c.age / c.life;
      if (t >= 1) {
        this.scene.remove(c.mesh);
        c.mat.dispose();
        this.chunks.splice(i, 1);
      } else if (t > 0.7) c.mesh.scale.copy(c.base).multiplyScalar(Math.max(0.001, 1 - (t - 0.7) / 0.3));
    }
  }

  /** Drops everything (room restart). */
  clear(): void {
    for (const s of this.slams) {
      this.scene.remove(s.mesh);
      s.mat.dispose();
    }
    for (const c of this.chunks) {
      this.scene.remove(c.mesh);
      c.mat.dispose();
    }
    this.slams = [];
    this.chunks = [];
  }
}
