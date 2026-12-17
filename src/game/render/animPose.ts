// The maths of body animation, free of Three.js: springs chasing poses, a frame of what the body is doing in, a pose out.
// Animator.ts draws the pose; tests read it. Every number comes from data/tuning/anim.json (+ a character's model.anim).
import { Anim, type AnimPoseDef, type AnimTuning } from '../../core/content/schema';

type SpringDef = { freq: number; damp: number };

/** A damped spring on one number. Fixed substeps keep it stable at any frame time. */
export class Spring {
  x = 0;
  v = 0;
  step(dt: number, target: number, s: SpringDef): void {
    const w = s.freq * Math.PI * 2;
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-w * w * (this.x - target) - 2 * s.damp * w * this.v) * h;
      this.x += this.v * h;
    }
  }
}

/** Overrides merged into a copy of `base` key by key; arrays and numbers are replaced. */
export function mergeDeep<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(over) || !base || typeof base !== 'object') return (over ?? base) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) out[k] = k in out ? mergeDeep(out[k], v) : v;
  return out as T;
}

const resolved = new WeakMap<AnimTuning, Map<string, AnimTuning>>();

/** The tuning a character animates by: `base` with its `model.anim` laid over. Throws on a mistake in the override. */
export function resolveAnim(base: AnimTuning, override?: Record<string, unknown>): AnimTuning {
  if (!override || Object.keys(override).length === 0) return base;
  const key = JSON.stringify(override);
  let cache = resolved.get(base);
  if (!cache) resolved.set(base, (cache = new Map()));
  let out = cache.get(key);
  if (!out) {
    const r = Anim.safeParse(mergeDeep(base, override));
    if (!r.success) throw new Error(`model.anim: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    cache.set(key, (out = r.data));
  }
  return out;
}

/** What the body is doing this frame. */
export interface AnimFrame {
  /** velocity in the body's own frame (x right, z forward), in units of its move speed */
  lx: number;
  lz: number;
  /** vertical velocity, m/s */
  vy: number;
  grounded: boolean;
  /** the skill state playing, if any: its name (or its `anim`) and how far through it (0..1) */
  state: { name: string; anim?: string; progress: number } | null;
  radius: number;
}

/** Scale, tilt and offset of the body, ready to apply. */
export interface Pose {
  sx: number;
  sy: number;
  sz: number;
  /** radians about the body's x (forward tilt), y and z (sideways) */
  rx: number;
  ry: number;
  rz: number;
  /** metres */
  y: number;
  z: number;
}

const ease = (t: number) => t * t * (3 - 2 * t);

export class PoseSolver {
  private t = 0;
  private bob = 0;
  private speed = 0;
  private wasGrounded = true;
  private prevVy = 0;
  private readonly sq = new Spring();
  private readonly along = new Spring();
  private readonly lift = new Spring();
  private readonly shift = new Spring();
  private readonly grow = new Spring();
  private readonly lean = [new Spring(), new Spring()];
  private readonly jig = [new Spring(), new Spring()];
  private readonly tilt = new Spring();
  private tremble = 0;
  private groundBlend = 1;
  /** which of `cfg.poses` is playing, for tests and the debug panel */
  poseName: string | null = null;
  /** the playing pose's limb targets and how far in (0..1), for the Animator's limb springs */
  limbDef: AnimPoseDef['limbs'] | null = null;
  limbK = 0;

  /** `seed` 0..1 offsets the idle phases, so a crowd doesn't breathe in step */
  constructor(private seed = 0) {
    this.t = seed * 10;
  }

  /** A hit: the body jiggles. `dx`/`dz` is the way the hit travelled in the body's frame; `strength` ~ 1 for a normal hit. */
  hit(cfg: AnimTuning, dx: number, dz: number, strength = 1): void {
    const len = Math.hypot(dx, dz) || 1;
    this.jig[0]!.v += (dx / len) * cfg.hurt.kick * strength;
    this.jig[1]!.v += (dz / len) * cfg.hurt.kick * strength;
    this.tilt.v += (dx / len) * cfg.hurt.kick * strength * 0.4;
  }

  step(dt: number, cfg: AnimTuning, f: AnimFrame): Pose {
    this.t += dt;
    const { idle, move } = cfg;
    const speed = Math.min(1.5, Math.hypot(f.lx, f.lz));

    // Starting squashes, stopping stretches, and the spring carries each one through its overshoot.
    if (dt > 0) this.sq.v -= (speed - this.speed) * move.squash.kick;
    this.speed = speed;
    if (f.grounded && !this.wasGrounded) this.sq.v -= move.air.landKick * Math.min(1.5, Math.max(0, -this.prevVy) / move.air.landSpeed);
    if (!f.grounded && this.wasGrounded && f.vy > 0.1) this.sq.v -= move.air.jumpKick;
    this.wasGrounded = f.grounded;
    this.prevVy = f.vy;
    this.sq.step(dt, 0, move.squash.spring);
    const air = f.grounded ? 0 : Math.max(-move.air.max, Math.min(move.air.max, Math.abs(f.vy) * move.air.stretch));

    // The pose a skill state asks for, if any.
    const poseName = f.state ? (f.state.anim ?? cfg.states[f.state.name] ?? null) : null;
    const def: AnimPoseDef | undefined = poseName ? cfg.poses[poseName] : undefined;
    this.poseName = def ? poseName : null;
    const k = def ? (def.build ? ease(f.state?.progress ?? 1) : 1) : 0;
    this.limbDef = def?.limbs ?? null;
    this.limbK = k;
    const spring = def?.spring ?? cfg.pose.spring;
    this.along.step(dt, (def?.stretch ?? 0) * k, spring);
    this.lift.step(dt, (def?.lift ?? 0) * k, spring);
    this.shift.step(dt, (def?.shift ?? 0) * k, spring);
    this.grow.step(dt, (def?.scale ?? 0) * k, spring);
    this.tremble += ((def?.tremble ?? 0) * k - this.tremble) * Math.min(1, dt * 20);

    // Leaning into the velocity (forward tilt about x, sideways about z).
    this.lean[0]!.step(dt, f.lz * move.lean.angle, move.lean.spring);
    this.lean[1]!.step(dt, -f.lx * move.lean.angle, move.lean.spring);
    for (const j of this.jig) j.step(dt, 0, cfg.hurt.spring);
    this.tilt.step(dt, 0, cfg.hurt.spring);

    // Idle breathing and a quivering membrane fade as the body gets going.
    const calm = 1 - 0.7 * Math.min(1, speed);
    const tau = Math.PI * 2;
    const ph = this.seed * tau;
    const breath = idle.breath.amount * calm * Math.sin(tau * idle.breath.hz * this.t + ph);
    const wx = idle.wobble.amount * calm * Math.sin(tau * idle.wobble.hz * this.t + ph * 1.7);
    const wz = idle.wobble.amount * calm * Math.sin(tau * idle.wobble.hz * 1.31 * this.t + ph * 0.6 + 1.3);

    // Steps: a hop per stride while it runs on the ground.
    this.groundBlend += ((f.grounded ? 1 : 0) - this.groundBlend) * Math.min(1, dt * 18);
    this.bob += dt * move.bob.hz * Math.min(1, speed);
    const hop = Math.abs(Math.sin(Math.PI * this.bob)) * move.bob.amount * f.radius * Math.min(1, speed * 2) * this.groundBlend;

    // Compose. Volume is kept: what the length gains the width gives up.
    const stretch = this.along.x;
    const height = this.lift.x + this.sq.x + air + breath - (wx + wz) * 0.5;
    const hk = Math.sqrt(Math.max(0.2, 1 + height));
    const grow = 1 + this.grow.x;
    const a = cfg.amount;
    const j0 = this.jig[0]!.x;
    const j1 = this.jig[1]!.x;
    const wob = Math.sin(this.t * 55) * this.tremble;
    const dev = (v: number) => 1 + (v - 1) * a;
    return {
      sx: dev((grow * (1 - stretch * 0.5) * (1 + wx + j0)) / hk),
      sy: dev(grow * (1 - stretch * 0.5) * (1 + height) * (1 - (j0 + j1) * 0.5)),
      sz: dev((grow * (1 + stretch) * (1 + wz + j1)) / hk),
      rx: (this.lean[0]!.x + j1 * cfg.hurt.tilt + wob * 0.5) * a,
      ry: Math.sin(this.t * 47 + 1) * this.tremble * a,
      rz: (this.lean[1]!.x + this.tilt.x * cfg.hurt.tilt - j0 * cfg.hurt.tilt + wob) * a,
      y: hop * a,
      z: this.shift.x * f.radius * a,
    };
  }
}
