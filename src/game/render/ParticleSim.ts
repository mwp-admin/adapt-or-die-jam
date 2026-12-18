import type { ParticleLayerDef, ParticlesTuning } from '../../core/content/schema';

/** What a caller says about one burst; everything else (look, counts, timing) is the recipe's. */
export interface EmitOpts {
  /** the way the burst is aimed (hit direction); layers with a `spread` fan around it, the rest go all round */
  dir?: { x: number; z: number };
  /** the colour recipe stops written "$" take (germ body colour, team colour) */
  color?: string;
  /** multiplies size, speed and spread radius (a brute dies bigger than a chaser) */
  scale?: number;
  /** multiplies the sprite count */
  count?: number;
  /** seconds added to every layer's delay */
  delay?: number;
}

/** Floats per sprite in each GPU buffer; the renderer's attributes mirror these. */
export const STRIDE = { pos: 3, color: 4, uv: 4, shape: 4, vel: 3 } as const;

interface Layer {
  def: ParticleLayerDef;
  /** per frame: u0, v0, u1, v1 */
  frames: number[][];
  /** per colour stop: r, g, b (linear 0..1) or null for the caller's "$" */
  colors: (number[] | null)[];
}

const DEG = Math.PI / 180;

function hex(c: string): number[] {
  let h = c.slice(1);
  if (h.length <= 4) h = [...h].map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * The CPU half of the particle system: recipes in, sprite state out, in flat typed arrays the renderer uploads as they
 * are. No three.js here, so the rules (counts, lifetimes, colour over life, capacity) are unit-testable.
 */
export class ParticleSim {
  readonly pos: Float32Array;
  readonly color: Float32Array;
  readonly uv: Float32Array;
  /** size, rotation, flat (0/1), stretch */
  readonly shape: Float32Array;
  readonly vel: Float32Array;
  /** how many sprites are alive; the first `count` slots of every buffer are valid */
  count = 0;

  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly tint: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly spin: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private readonly layerOf: Int32Array;
  private readonly recipes = new Map<string, Layer[]>();
  private readonly layers: Layer[] = [];
  private readonly capacity: number;
  /** emitted so far this run, for tests and the debug panel */
  emitted = 0;

  constructor(
    private readonly cfg: ParticlesTuning,
    /** 1 = full; ?lowfx passes `cfg.lowfxCount` */
    private readonly countMul = 1,
  ) {
    this.capacity = cfg.capacity;
    const n = this.capacity;
    this.pos = new Float32Array(n * STRIDE.pos);
    this.color = new Float32Array(n * STRIDE.color);
    this.uv = new Float32Array(n * STRIDE.uv);
    this.shape = new Float32Array(n * STRIDE.shape);
    this.vel = new Float32Array(n * STRIDE.vel);
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.tint = new Float32Array(n * 3);
    this.size0 = new Float32Array(n);
    this.size1 = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.gravity = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.layerOf = new Int32Array(n);
    const { grid, cells, spans = {} } = cfg.atlas;
    for (const [name, r] of Object.entries(cfg.recipes)) {
      const compiled = r.layers.map((def, i) => {
        const names = Array.isArray(def.frame) ? def.frame : [def.frame];
        const frames = names.map((f) => {
          const idx = cells.indexOf(f);
          if (idx < 0) throw new Error(`particles.json › recipes.${name}.layers[${i}].frame: unknown cell "${f}"`);
          const col = idx % grid;
          const row = Math.floor(idx / grid);
          const span = spans[f] ?? 1;
          return [col / grid, 1 - (row + span) / grid, (col + span) / grid, 1 - row / grid];
        });
        const layer: Layer = { def, frames, colors: def.color.map((c) => (c === '$' ? null : hex(c))) };
        this.layers.push(layer);
        return layer;
      });
      this.recipes.set(name, compiled);
    }
  }

  has(recipe: string): boolean {
    return this.recipes.has(recipe);
  }

  /** Spawn a recipe at a world point. An unknown name is a no-op (a missing look must never break a hit). */
  emit(recipe: string, at: { x: number; y: number; z: number }, o: EmitOpts = {}): void {
    const layers = this.recipes.get(recipe);
    if (!layers) return;
    const scale = o.scale ?? 1;
    const tint = hex(o.color ?? '#ffffff');
    const aim = o.dir && (o.dir.x || o.dir.z) ? Math.atan2(o.dir.x, o.dir.z) : null;
    for (const layer of layers) {
      const d = layer.def;
      const n = Math.round(roll(d.count) * (o.count ?? 1) * this.countMul);
      for (let k = 0; k < n; k++) {
        if (this.count >= this.capacity) return;
        const i = this.count++;
        this.emitted++;
        const spread = d.spread ?? 180;
        const heading = aim !== null && spread < 180 ? aim + (Math.random() * 2 - 1) * spread * DEG : Math.random() * Math.PI * 2;
        const speed = roll(d.speed ?? 0) * scale;
        const vx = Math.sin(heading) * speed;
        const vz = Math.cos(heading) * speed;
        const vy = roll(d.lift ?? 0) * scale;
        const rad = roll(d.radius ?? 0) * scale;
        const a = Math.random() * Math.PI * 2;
        this.pos[i * 3] = at.x + Math.sin(a) * rad;
        this.pos[i * 3 + 1] = at.y + roll(d.height ?? 0) * scale;
        this.pos[i * 3 + 2] = at.z + Math.cos(a) * rad;
        this.vel[i * 3] = vx;
        this.vel[i * 3 + 1] = vy;
        this.vel[i * 3 + 2] = vz;
        this.age[i] = -((o.delay ?? 0) + roll(d.delay ?? 0));
        this.life[i] = Math.max(0.01, roll(d.life));
        const s0 = roll(d.size) * scale;
        this.size0[i] = s0;
        this.size1[i] = d.sizeEnd === undefined ? s0 : roll(d.sizeEnd) * scale;
        this.spin[i] = roll(d.spin ?? 0) * DEG;
        this.gravity[i] = d.gravity ?? 0;
        this.drag[i] = d.drag ?? 0;
        this.tint[i * 3] = tint[0]!;
        this.tint[i * 3 + 1] = tint[1]!;
        this.tint[i * 3 + 2] = tint[2]!;
        this.layerOf[i] = this.layers.indexOf(layer);
        const f = layer.frames[Math.floor(Math.random() * layer.frames.length)]!;
        this.uv.set(f, i * 4);
        this.shape[i * 4 + 1] = roll(d.rot ?? 0) * DEG + (d.aim !== undefined && aim !== null ? Math.PI / 2 - aim - d.aim * DEG : 0);
        this.shape[i * 4 + 2] = (d.flat ? 1 : 0) + (d.solid ? 2 : 0) + (d.paint ? 4 : 0); // bit 0 = lies flat, bit 1 = alpha-blended goo, bit 2 = painted colours
        this.shape[i * 4 + 3] = d.stretch ?? 0;
        this.write(i, 0);
        if (this.age[i]! < 0) this.shape[i * 4] = 0;
      }
    }
  }

  update(dt: number): void {
    for (let i = this.count - 1; i >= 0; i--) {
      const age = (this.age[i]! += dt);
      if (age >= this.life[i]!) {
        this.kill(i);
        continue;
      }
      if (age < 0) {
        this.shape[i * 4] = 0; // not born yet
        continue;
      }
      const drag = Math.max(0, 1 - this.drag[i]! * dt);
      const vx = (this.vel[i * 3]! *= drag);
      const vy = (this.vel[i * 3 + 1]! = this.vel[i * 3 + 1]! * drag + this.gravity[i]! * dt);
      const vz = (this.vel[i * 3 + 2]! *= drag);
      this.pos[i * 3]! += vx * dt;
      this.pos[i * 3 + 1]! += vy * dt;
      this.pos[i * 3 + 2]! += vz * dt;
      this.shape[i * 4 + 1]! += this.spin[i]! * dt;
      this.write(i, age / this.life[i]!);
    }
  }

  /** Size and colour at life fraction `t`. */
  private write(i: number, t: number): void {
    const layer = this.layers[this.layerOf[i]!]!;
    this.shape[i * 4] = this.size0[i]! + (this.size1[i]! - this.size0[i]!) * t;
    const stops = layer.colors;
    const p = t * (stops.length - 1);
    const lo = Math.min(stops.length - 1, Math.floor(p));
    const hi = Math.min(stops.length - 1, lo + 1);
    const f = p - lo;
    for (let c = 0; c < 3; c++) {
      const a = (stops[lo] ?? this.tintOf(i))[c]!;
      const b = (stops[hi] ?? this.tintOf(i))[c]!;
      this.color[i * 4 + c] = (a + (b - a) * f) * (layer.def.shade ?? 1);
    }
    const al = layer.def.alpha;
    const q = t * (al.length - 1);
    const l2 = Math.min(al.length - 1, Math.floor(q));
    const h2 = Math.min(al.length - 1, l2 + 1);
    this.color[i * 4 + 3] = al[l2]! + (al[h2]! - al[l2]!) * (q - l2);
  }

  private tintScratch = [0, 0, 0];
  private tintOf(i: number): number[] {
    this.tintScratch[0] = this.tint[i * 3]!;
    this.tintScratch[1] = this.tint[i * 3 + 1]!;
    this.tintScratch[2] = this.tint[i * 3 + 2]!;
    return this.tintScratch;
  }

  /** Swap-remove: the last sprite takes slot `i`. */
  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    const move = (a: Float32Array | Int32Array, w: number) => a.copyWithin(i * w, last * w, last * w + w);
    move(this.pos, 3);
    move(this.color, 4);
    move(this.uv, 4);
    move(this.shape, 4);
    move(this.vel, 3);
    move(this.tint, 3);
    for (const a of [this.age, this.life, this.size0, this.size1, this.spin, this.gravity, this.drag, this.layerOf]) move(a, 1);
  }

  clear(): void {
    this.count = 0;
  }
}

function roll(v: number | [number, number]): number {
  return typeof v === 'number' ? v : v[0] + Math.random() * (v[1] - v[0]);
}
