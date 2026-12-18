import * as THREE from 'three';

/** Look of one bolt (data: `bolt` of a stage config). Defaults suit the Brain: icy cyan glow, white core, 12 Hz re-roll. */
export interface BoltCfg {
  from: [number, number, number];
  to: [number, number, number];
  /** path points; more = finer zigzag */
  segments: number;
  /** sideways zigzag of the lowest octave, m (shrinks toward the ends); each finer octave is about half as big */
  jitter: number;
  /** how far the middle sags (negative) or arches (positive), m */
  arch: number;
  hz: number;
  /** glow half-width and white core half-width, m */
  glow: number;
  core: number;
  color: string;
  coreColor: string;
  intensity: number;
  /** short side branches per roll */
  forks: number;
  /** how far the forks run (m, lo..hi), their angle off the main path (deg, lo..hi) and how much they droop toward the floor, m */
  forkLen: [number, number];
  forkAngle: [number, number];
  forkDroop: number;
  /** fainter strands running alongside the main path, and how far apart they sit, m */
  strands: number;
  strandGap: number;
  /** sparks thrown from the midpoint per strong roll (0 = none) */
  sparks: number;
}

export const BOLT_DEFAULTS: Omit<BoltCfg, 'from' | 'to'> = {
  segments: 28,
  jitter: 0.9,
  arch: -0.6,
  hz: 12,
  glow: 0.34,
  core: 0.07,
  color: '#5ab8ff',
  coreColor: '#ffffff',
  intensity: 1.5,
  forks: 2,
  forkLen: [0.8, 1.3],
  forkAngle: [30, 60],
  forkDroop: 0,
  strands: 1,
  strandGap: 0.4,
  sparks: 22,
};

/** points per fork (they are short) */
const FORK_POINTS = 10;

/** Camera-facing ribbon: 3 vertices per path point (edge, centre, edge), the centre bright and the edges black, so it fades soft when added. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private col: Float32Array;

  constructor(maxPoints: number, private halfWidth: number, private color: THREE.Color, scene: THREE.Object3D) {
    this.pos = new Float32Array(maxPoints * 9);
    this.col = new Float32Array(maxPoints * 9);
    const idx: number[] = [];
    // a path is drawn as quads between consecutive points; a path break is a degenerate (zero-area) quad
    for (let i = 0; i < maxPoints - 1; i++) {
      const a = i * 3;
      const b = (i + 1) * 3;
      idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.userData.bloom = true;
    scene.add(this.mesh);
  }

  /** Write `paths` (each a list of points with a 0..1 brightness) facing `cam`; unused points collapse to nothing. */
  write(paths: { p: THREE.Vector3; k: number }[][], cam: THREE.Vector3, gain: number): void {
    let v = 0;
    const t = new THREE.Vector3();
    const view = new THREE.Vector3();
    const side = new THREE.Vector3();
    const dead = (p: THREE.Vector3): void => {
      // a zero-width black point: the quad joining two of them (or one to a path end) draws nothing
      const o = v * 9;
      this.pos.set([p.x, p.y, p.z, p.x, p.y, p.z, p.x, p.y, p.z], o);
      this.col.fill(0, o, o + 9);
      v++;
    };
    for (const path of paths) {
      dead(path[0]!.p);
      for (let i = 0; i < path.length; i++) {
        const cur = path[i]!;
        const a = path[Math.max(0, i - 1)]!.p;
        const b = path[Math.min(path.length - 1, i + 1)]!.p;
        t.subVectors(b, a).normalize();
        view.subVectors(cam, cur.p).normalize();
        side.crossVectors(t, view).normalize().multiplyScalar(this.halfWidth * (0.35 + 0.65 * cur.k));
        const o = v * 9;
        const br = cur.k * gain;
        this.pos.set([cur.p.x - side.x, cur.p.y - side.y, cur.p.z - side.z, cur.p.x, cur.p.y, cur.p.z, cur.p.x + side.x, cur.p.y + side.y, cur.p.z + side.z], o);
        this.col.set([0, 0, 0, this.color.r * br, this.color.g * br, this.color.b * br, 0, 0, 0], o);
        v++;
      }
      dead(path[path.length - 1]!.p);
    }
    // park the rest on the last point
    const cap = this.pos.length / 9;
    const rest = paths.length ? paths[paths.length - 1]![paths[paths.length - 1]!.length - 1]!.p : new THREE.Vector3();
    for (; v < cap; v++) {
      const o = v * 9;
      this.pos.set([rest.x, rest.y, rest.z, rest.x, rest.y, rest.z, rest.x, rest.y, rest.z], o);
      this.col.fill(0, o, o + 9);
    }
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.mesh.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(scene: THREE.Object3D): void {
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** a soft round glow, made from numbers (no canvas, so it also builds in node) */
function glowTexture(): THREE.DataTexture {
  const n = 64;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2;
      const a = Math.max(0, 1 - r) ** 2.2;
      d.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(d, n, n);
  t.needsUpdate = true;
  return t;
}

/**
 * A flickering lightning bolt from one crown to another: a jagged path re-rolled `hz` times a second (with the odd dim beat), a wide cyan
 * glow ribbon under a thin white core, short forks, a flare at each end and at the midpoint, and a small spark burst from the midpoint.
 * Everything is additive, so it lights up a dark scene without needing a bloom pass. Data: `bolt` of a biome.
 */
export class Bolt {
  private glow: Ribbon;
  private core: Ribbon;
  private flares: THREE.Sprite[] = [];
  private sparks: THREE.Points;
  private sparkVel: THREE.Vector3[] = [];
  private sparkAge: number[] = [];
  private sparkLife = 0.4;
  private paths: { p: THREE.Vector3; k: number }[][] = [];
  private clock = 0;
  private roll = 0;
  private level = 1;
  private tex = glowTexture();
  private mid = new THREE.Vector3();

  constructor(
    private scene: THREE.Object3D,
    private cfg: BoltCfg,
    private camera: () => THREE.Vector3,
  ) {
    const maxPoints = (cfg.segments + 1) * (1 + cfg.strands) + cfg.forks * FORK_POINTS + 2 * (cfg.forks + cfg.strands + 1) + 2;
    this.glow = new Ribbon(maxPoints, cfg.glow, new THREE.Color(cfg.color), scene);
    this.core = new Ribbon(maxPoints, cfg.core, new THREE.Color(cfg.coreColor), scene);
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: cfg.color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
      s.renderOrder = 4;
      s.userData.bloom = true;
      scene.add(s);
      this.flares.push(s);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cfg.sparks * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.sparks = new THREE.Points(
      g,
      new THREE.PointsMaterial({ map: this.tex, color: '#bfeaff', size: 0.5, sizeAttenuation: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 5;
    this.sparks.userData.bloom = true;
    this.sparks.visible = false;
    scene.add(this.sparks);
    for (let i = 0; i < cfg.sparks; i++) {
      this.sparkVel.push(new THREE.Vector3());
      this.sparkAge.push(Infinity);
    }
    this.reroll();
  }

  /** this roll's brightness, 0..~1.3 (lights follow it so the floor flickers with the bolt) */
  get brightness(): number {
    return this.level;
  }

  /** a point of this roll's main path, u 0..1 from the first crown (for lights that ride the bolt) */
  pointAt(u: number, out: THREE.Vector3): THREE.Vector3 {
    const main = this.paths[0]!;
    return out.copy(main[Math.round(Math.min(1, Math.max(0, u)) * (main.length - 1))]!.p);
  }

  /** midpoint of the bolt (where the sparks fly from) */
  get midpoint(): THREE.Vector3 {
    return this.mid;
  }

  private reroll(): void {
    const { from, to, segments, jitter, arch, forks } = this.cfg;
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    dir.normalize();
    // two directions across the bolt: up, and sideways on the ground
    const up = new THREE.Vector3(0, 1, 0);
    const across = new THREE.Vector3().crossVectors(dir, up).normalize();
    const main: { p: THREE.Vector3; k: number }[] = [];
    // fractal jag: a few octaves of value noise along the path, each twice as fine and half as tall
    const wob = (): ((u: number) => number) => {
      const oct: number[][] = [];
      for (let o = 0; o < 4; o++) oct.push(Array.from({ length: 5 * 2 ** o }, () => Math.random() * 2 - 1));
      return (u) => {
        let sum = 0;
        for (let o = 0; o < oct.length; o++) {
          const knots = oct[o]!;
          const x = u * (knots.length - 1);
          const i = Math.min(knots.length - 2, Math.floor(x));
          sum += (knots[i]! + (knots[i + 1]! - knots[i]!) * (x - i)) * 0.5 ** o;
        }
        return sum * 0.55;
      };
    };
    const sideWob = wob();
    const upWob = wob();
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const env = Math.sin(Math.PI * u) ** 0.6; // calm at the crowns
      const p = a.clone().lerp(b, u);
      p.addScaledVector(across, sideWob(u) * jitter * env).addScaledVector(up, upWob(u) * jitter * 0.8 * env + arch * Math.sin(Math.PI * u));
      main.push({ p, k: 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, u * 1.3 + 0.1)) });
    }
    this.paths = [main];
    // fainter strands that hug the main path, each pushed to its own side and jittering on its own
    for (let k = 0; k < this.cfg.strands; k++) {
      const side = (k % 2 ? 1 : -1) * (1 + Math.floor(k / 2) * 0.7);
      const strand: { p: THREE.Vector3; k: number }[] = [];
      let w = 0;
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        w = w * 0.5 + (Math.random() * 2 - 1) * jitter * 0.2;
        const q = main[i]!.p.clone().addScaledVector(across, side * this.cfg.strandGap * Math.sin(Math.PI * u) ** 0.7 + w * Math.sin(Math.PI * u));
        strand.push({ p: q, k: main[i]!.k * 0.4 });
      }
      this.paths.push(strand);
    }
    for (let f = 0; f < forks; f++) {
      const at = 4 + Math.floor(Math.random() * (segments - 8));
      const base = main[at]!.p;
      // short branch 30-60 degrees off the path, in the sideways/up plane around it (never a drip to the floor)
      const tan = new THREE.Vector3().subVectors(main[at + 1]!.p, main[at - 1]!.p).normalize();
      const [a0, a1] = this.cfg.forkAngle;
      const ang = ((a0 + Math.random() * (a1 - a0)) * Math.PI) / 180;
      const roll = Math.random() * Math.PI;
      const perp = new THREE.Vector3().addScaledVector(across, Math.cos(roll)).addScaledVector(up, Math.sin(roll)).addScaledVector(tan, 0);
      perp.addScaledVector(tan, -perp.dot(tan)).normalize().multiplyScalar(Math.random() < 0.5 ? 1 : -1);
      const out = tan.clone().multiplyScalar(Math.cos(ang) * (Math.random() < 0.5 ? 1 : -1)).addScaledVector(perp, Math.sin(ang));
      if (out.y < -0.2) out.y = -0.2;
      out.normalize();
      const flen = this.cfg.forkLen[0] + Math.random() * (this.cfg.forkLen[1] - this.cfg.forkLen[0]);
      const fork: { p: THREE.Vector3; k: number }[] = [];
      let w = 0;
      for (let i = 0; i < FORK_POINTS; i++) {
        const u = i / (FORK_POINTS - 1);
        w = w * 0.3 + (Math.random() * 2 - 1) * flen * 0.08;
        fork.push({ p: base.clone().addScaledVector(out, flen * u).addScaledVector(across, w * u).addScaledVector(up, -this.cfg.forkDroop * u * u), k: 0.6 * (1 - u) + 0.05 });
      }
      this.paths.push(fork);
    }
    this.mid.copy(main[Math.floor(segments / 2)]!.p);
    // flicker: mostly bright, sometimes a dim beat, rarely a near-blackout
    const r = Math.random();
    this.level = r < 0.08 ? 0.15 : r < 0.3 ? 0.55 + Math.random() * 0.2 : 0.9 + Math.random() * 0.4;
    if (this.cfg.sparks > 0 && this.level > 0.8 && Math.random() < 0.7) this.burst();
    this.roll++;
  }

  private burst(): void {
    const g = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.sparkVel.length; i++) {
      g.setXYZ(i, this.mid.x, this.mid.y, this.mid.z);
      const th = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 5;
      this.sparkVel[i]!.set(Math.cos(th) * sp, 1 + Math.random() * 4, Math.sin(th) * sp);
      this.sparkAge[i] = Math.random() * 0.05;
    }
    this.sparks.visible = true;
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.clock >= 1 / this.cfg.hz) {
      this.clock = this.clock % (1 / this.cfg.hz);
      this.reroll();
    }
    const cam = this.camera();
    const gain = this.cfg.intensity * this.level;
    this.glow.write(this.paths, cam, gain * 0.7);
    this.core.write(this.paths, cam, gain * 1.1);
    const main = this.paths[0]!;
    const ends = [main[0]!.p, this.mid, main[main.length - 1]!.p];
    const size = [2.2, 1.7, 2.2];
    for (let i = 0; i < 3; i++) {
      const s = this.flares[i]!;
      s.position.copy(ends[i]!);
      s.scale.setScalar(size[i]! * (0.8 + 0.4 * this.level));
      (s.material as THREE.SpriteMaterial).opacity = Math.min(1, 0.5 * this.level + 0.1);
    }
    // sparks: fly out from the midpoint, fall, fade (size shrinks by dimming through the colour)
    if (this.sparks.visible) {
      const g = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
      let alive = 0;
      for (let i = 0; i < this.sparkVel.length; i++) {
        this.sparkAge[i]! += dt;
        const age = this.sparkAge[i]!;
        if (age > this.sparkLife) {
          g.setXYZ(i, 0, -50, 0);
          continue;
        }
        alive++;
        const v = this.sparkVel[i]!;
        v.y -= 14 * dt;
        v.multiplyScalar(1 - 2 * dt);
        g.setXYZ(i, g.getX(i) + v.x * dt, g.getY(i) + v.y * dt, g.getZ(i) + v.z * dt);
      }
      g.needsUpdate = true;
      (this.sparks.material as THREE.PointsMaterial).opacity = 1;
      if (!alive) this.sparks.visible = false;
    }
  }

  dispose(): void {
    this.glow.dispose(this.scene);
    this.core.dispose(this.scene);
    for (const s of this.flares) {
      this.scene.remove(s);
      (s.material as THREE.Material).dispose();
    }
    this.scene.remove(this.sparks);
    this.sparks.geometry.dispose();
    (this.sparks.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}
