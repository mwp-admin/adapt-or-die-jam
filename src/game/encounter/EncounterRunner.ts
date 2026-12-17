import type { EncounterDef } from '../../core';
import type { RolledWave } from './roll';

export interface Point {
  x: number;
  z: number;
}

/** A germ about to appear: draw a ground telegraph at x,z for `tell` seconds. */
export interface TelegraphCmd {
  kind: 'telegraph';
  who: string;
  x: number;
  z: number;
  tell: number;
}
/** Create the germ now. `hpMul` is the difficulty scaling for its max HP. */
export interface SpawnCmd {
  kind: 'spawn';
  who: string;
  x: number;
  z: number;
  hpMul: number;
  boss: boolean;
}
export type EncounterCmd = TelegraphCmd | SpawnCmd;

export interface RunnerOptions {
  /** the room's spawn points (data/rooms: atlas) */
  points: readonly Point[];
  /** germs spawn at least this far from the player when a point allows (tuning/waves.json spawnMinDist) */
  minDist: number;
  /** seconds a spawn is telegraphed on the ground before the germ appears (tuning/waves.json spawnTell) */
  tell: number;
  /** 1 = the incursion's base difficulty (data/meta/incursions `difficulty`) */
  difficulty: number;
  /** the boss of the boss room; the incursion rolls one per visit. Default: the encounter file's `boss`. */
  boss?: string;
  /** 0..1, injectable for tests */
  rng?: () => number;
}

/** Germ count at a difficulty: +`countMulPerDifficulty` of the base per step above 1, at least 1. */
export function scaledCount(def: Pick<EncounterDef, 'countMulPerDifficulty'>, base: number, difficulty: number): number {
  return Math.max(1, Math.round(base * (1 + def.countMulPerDifficulty * Math.max(0, difficulty - 1))));
}
export function hpMulFor(def: Pick<EncounterDef, 'hpMulPerDifficulty'>, difficulty: number): number {
  return 1 + def.hpMulPerDifficulty * Math.max(0, difficulty - 1);
}

/**
 * The spawn schedule of one room (the `waves` rolled or authored for it, or `'boss'`), as plain data in, commands out.
 * Waves: the first starts `delay` s after the room starts; each next one `delay` s after the previous wave is dead. Every
 * germ is telegraphed for `tell` s before it spawns, so nothing appears on top of the player. `room: 'boss'` runs the boss alone.
 * Call `update(dt, alive, player)` each tick with the number of this room's germs still alive; it returns what to do now.
 */
export class EncounterRunner {
  private wave = 0;
  private timer: number;
  private queue: { who: string; x: number; z: number; at: number; boss: boolean }[] = [];
  private clock = 0;
  private readonly rng: () => number;
  private readonly hpMul: number;
  private bossDone = false;

  constructor(readonly def: Pick<EncounterDef, 'id' | 'boss' | 'hpMulPerDifficulty' | 'countMulPerDifficulty'>, readonly plan: readonly RolledWave[] | 'boss', private readonly opts: RunnerOptions) {
    if (opts.points.length === 0) throw new Error(`encounter "${def.id}": room has no spawn points`);
    if (plan !== 'boss' && plan.length === 0) throw new Error(`encounter "${def.id}": room has no waves`);
    this.rng = opts.rng ?? Math.random;
    this.hpMul = hpMulFor(def, opts.difficulty);
    this.timer = plan === 'boss' ? 1 : plan[0]!.delay;
  }

  get cleared(): boolean {
    return this.done && this.queue.length === 0 && this.lastAlive === 0;
  }
  /** Waves not yet started (0 once the last has spawned). */
  get wavesLeft(): number {
    return this.plan === 'boss' ? (this.bossDone ? 0 : 1) : this.plan.length - this.wave;
  }
  private get done(): boolean {
    return this.wavesLeft === 0;
  }
  private lastAlive = 1;

  update(dt: number, alive: number, player: Point): EncounterCmd[] {
    this.clock += dt;
    this.lastAlive = alive;
    const out: EncounterCmd[] = [];
    // telegraphs that have run their course turn into germs
    while (this.queue.length > 0 && this.queue[0]!.at <= this.clock) {
      const q = this.queue.shift()!;
      out.push({ kind: 'spawn', who: q.who, x: q.x, z: q.z, hpMul: this.hpMul, boss: q.boss });
    }
    if (this.queue.length > 0 || alive > 0 || this.done) return out;
    this.timer -= dt;
    if (this.timer > 0) return out;
    for (const who of this.nextWave()) {
      const at = this.pick(player);
      this.queue.push({ ...who, x: at.x, z: at.z, at: this.clock + this.opts.tell });
      out.push({ kind: 'telegraph', who: who.who, x: at.x, z: at.z, tell: this.opts.tell });
    }
    if (this.opts.tell === 0) {
      while (this.queue.length > 0) {
        const q = this.queue.shift()!;
        out.push({ kind: 'spawn', who: q.who, x: q.x, z: q.z, hpMul: this.hpMul, boss: q.boss });
      }
    }
    return out;
  }

  /** The germs of the next wave (advances the schedule). */
  private nextWave(): { who: string; boss: boolean }[] {
    if (this.plan === 'boss') {
      this.bossDone = true;
      return [{ who: this.opts.boss ?? this.def.boss, boss: true }];
    }
    const waves = this.plan;
    const spawn = waves[this.wave]!.spawn;
    this.wave++;
    this.timer = waves[this.wave]?.delay ?? 0;
    const list: { who: string; boss: boolean }[] = [];
    for (const [who, n] of Object.entries(spawn)) {
      for (let i = 0; i < scaledCount(this.def, n, this.opts.difficulty); i++) list.push({ who, boss: false });
    }
    return list;
  }

  /** A random point at least `minDist` from the player and not already taken by this wave; else the farthest free one. */
  private pick(player: Point): Point {
    const taken = new Set(this.queue.map((q) => `${q.x},${q.z}`));
    const dist = (p: Point) => Math.hypot(p.x - player.x, p.z - player.z);
    let pool = this.opts.points.filter((p) => !taken.has(`${p.x},${p.z}`));
    if (pool.length === 0) pool = [...this.opts.points];
    const far = pool.filter((p) => dist(p) >= this.opts.minDist);
    if (far.length > 0) return far[Math.floor(this.rng() * far.length) % far.length]!;
    return pool.reduce((best, p) => (dist(p) > dist(best) ? p : best));
  }
}
