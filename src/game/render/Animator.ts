// Drives a body's animation from data (data/tuning/anim.json): idle breathing, lean, squash and stretch, attack tells,
// hurt jiggle, and the wiggle of named nodes (`tail`, `cilia_0`, `tentacle_1`, `nucleus`). No per-germ code: a character
// just gets a body and a `model.anim` override if it needs one.
import * as THREE from 'three';
import type { AnimTuning } from '../../core/content/schema';
import { PoseSolver, resolveAnim, type AnimFrame } from './animPose';

/** The skill state of a body, as the animation needs it. */
export interface AnimSource {
  /** the body's facing (radians about y, the view's rotation) */
  facing: number;
  /** world velocity */
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  /** the state the character is playing now */
  state: AnimFrame['state'];
}

interface Wiggle {
  obj: THREE.Object3D;
  rule: string;
  index: number;
  rot: THREE.Euler;
  pos: THREE.Vector3;
  scale: THREE.Vector3;
}

/** Nodes are found by name: `tail`, or `cilia_0`, `cilia_1`... (the suffix is the phase offset). */
function nodeKey(name: string, rules: AnimTuning['nodes']): { rule: string; index: number } | null {
  if (name in rules) return { rule: name, index: 0 };
  const m = /^(.+)_(\d+)$/.exec(name);
  return m && m[1]! in rules ? { rule: m[1]!, index: Number(m[2]) } : null;
}

export class Animator {
  /** The group the body hangs from: scaled, tilted and shifted about the feet. */
  readonly root = new THREE.Group();
  private readonly solver: PoseSolver;
  private wiggles: Wiggle[] = [];
  private time = 0;
  private lastCfg: AnimTuning | null = null;

  /**
   * `body` (the hit-squash group) is moved under `root`, and `root` goes under `view`.
   * `tuning` is read every frame, so editing anim.json shows at once.
   */
  constructor(
    view: THREE.Object3D,
    private readonly body: THREE.Object3D,
    private readonly tuning: () => AnimTuning,
    private readonly override: Record<string, unknown> | undefined,
    private readonly radius: number,
    private readonly moveSpeed: number,
    seed = Math.random(),
  ) {
    this.solver = new PoseSolver(seed);
    this.time = seed * 7;
    this.root.name = 'anim';
    view.add(this.root);
    this.root.add(body);
  }

  get cfg(): AnimTuning {
    return resolveAnim(this.tuning(), this.override);
  }

  /** how many nodes are being wiggled (tests, debug) */
  get wiggling(): number {
    return this.wiggles.length;
  }

  get poseName(): string | null {
    return this.solver.poseName;
  }

  /** Call after the body gains nodes (a new part); also run lazily on the first update. */
  bindNodes(): void {
    const rules = this.cfg.nodes;
    this.wiggles = [];
    this.body.traverse((o) => {
      const k = nodeKey(o.name, rules);
      if (k) this.wiggles.push({ obj: o, ...k, rot: o.rotation.clone(), pos: o.position.clone(), scale: o.scale.clone() });
    });
    this.lastCfg = rules ? this.cfg : null;
  }

  /** The body was hit: it jiggles along `dir` (world). */
  hit(dir: { x: number; z: number }, facing: number, strength = 1): void {
    const s = Math.sin(facing);
    const c = Math.cos(facing);
    this.solver.hit(this.cfg, dir.x * c - dir.z * s, dir.x * s + dir.z * c, strength);
  }

  update(dt: number, src: AnimSource): void {
    const cfg = this.cfg;
    if (cfg !== this.lastCfg) this.bindNodes();
    this.time += dt;
    const s = Math.sin(src.facing);
    const c = Math.cos(src.facing);
    const ref = Math.max(0.5, this.moveSpeed);
    const lx = (src.vx * c - src.vz * s) / ref;
    const lz = (src.vx * s + src.vz * c) / ref;
    const p = this.solver.step(dt, cfg, { lx, lz, vy: src.vy, grounded: src.grounded, state: src.state, radius: this.radius });
    if (cfg.procedural) {
      this.root.scale.set(p.sx, p.sy, p.sz);
      this.root.rotation.set(p.rx, p.ry, p.rz);
      this.root.position.set(0, p.y, p.z);
    } else {
      this.root.scale.set(1, 1, 1);
      this.root.rotation.set(0, 0, 0);
      this.root.position.set(0, 0, 0);
    }
    this.wiggle(cfg, Math.min(1, Math.hypot(lx, lz)));
  }

  private wiggle(cfg: AnimTuning, speed: number): void {
    const tau = Math.PI * 2;
    for (const w of this.wiggles) {
      const r = cfg.nodes[w.rule]!;
      const boost = 1 + r.moveBoost * speed;
      const a = r.amount * boost;
      const ph = tau * r.hz * boost * this.time + w.index * r.phaseStep;
      if (r.kind === 'sine') {
        w.obj.rotation.copy(w.rot);
        w.obj.rotation[r.axis] += a * Math.sin(ph);
      } else if (r.kind === 'drift') {
        const R = r.amount * this.radius;
        w.obj.position.set(
          w.pos.x + R * Math.sin(ph + w.index),
          w.pos.y + R * 0.6 * Math.sin(ph * 1.3 + 1 + w.index),
          w.pos.z + R * Math.cos(ph * 0.8 + w.index),
        );
      } else {
        w.obj.scale.copy(w.scale).multiplyScalar(1 + a * Math.sin(ph));
      }
    }
  }
}
