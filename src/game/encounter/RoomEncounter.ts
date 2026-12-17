import type { Character, CharacterDef, EncounterDef, EncounterTuningDef } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { EncounterRunner, type Point, type SpawnCmd, type TelegraphCmd } from './EncounterRunner';
import { rollRoom, type RolledWave } from './roll';

/** What the scene gives the encounter so it can put germs in the world (combat world, physics, renderer live there). */
export interface EncounterHost {
  /** Create the germ (`who` is a character id) and register it in the combat world; return its character. HP scaling is applied by the encounter. */
  spawn(cmd: SpawnCmd): Character;
  /** Draw a ground marker at x,z for `cmd.tell` seconds. */
  telegraph(cmd: TelegraphCmd): void;
  /** Take a germ out of the world (room ended with it alive). */
  despawn(ch: Character): void;
  /** Where the player stands now. */
  player(): Point;
}

/** The slice of the run scene's `RoomStart` an encounter needs. */
export interface RoomInfo {
  enemySpawns: Point[];
  bossSpawn?: Point;
  isBoss: boolean;
  /** 0-based index in the run */
  index: number;
  /** how many rooms the run has (the boss room is the last); lets the encounter find the room before the boss */
  total?: number;
}

export interface RoomEncounterOptions {
  def: EncounterDef;
  /** data/tuning/waves.json spawnMinDist and spawnTell */
  minDist: number;
  tell: number;
  difficulty: number;
  /** germ pool and roll tuning, for encounters without hand-authored rooms (data/tuning/encounter.json) */
  chars: ReadonlyMap<string, CharacterDef>;
  tune: EncounterTuningDef;
  /** overrides the encounter's threat (the incursion knows it) */
  threat?: number;
  /** the rolled boss for the boss room (default: the encounter file's) */
  boss?: string;
  rng?: () => number;
}

/**
 * One room's fight, wired to the run scene's hooks: `start` on `onRoomStart`, `update(dt)` each tick, `alive()` for
 * `enemiesAlive`, `end()` on `onRoomEnd`. The schedule itself is the EncounterRunner; this only owns the live germs.
 * A boss room runs the boss alone at `bossSpawn`. Rooms come from the encounter's authored list (past its end the last one
 * repeats), or, when it has none, are rolled from the germ pool: 2 families, only germs of tier <= threat.
 */
export class RoomEncounter {
  private runner: EncounterRunner | null = null;
  private live = new Set<Character>();

  constructor(private readonly host: EncounterHost, private readonly opts: RoomEncounterOptions) {}

  start(room: RoomInfo): void {
    this.end();
    this.rolledFamilies = [];
    this.planned = 0;
    const { def } = this.opts;
    const points = room.isBoss ? (room.bossSpawn ? [room.bossSpawn] : room.enemySpawns) : room.enemySpawns;
    if (points.length === 0) {
      this.runner = null; // nowhere to spawn: the room opens at once rather than soft-locking
      return;
    }
    const waves = room.isBoss ? 'boss' : this.plan(room.index, room.total);
    if (waves !== 'boss') this.planned = waves.reduce((n, w) => n + Object.values(w.spawn).reduce((a, b) => a + b, 0), 0);
    this.runner = new EncounterRunner(def, waves, { points, minDist: room.isBoss ? 0 : this.opts.minDist, tell: this.opts.tell, difficulty: this.opts.difficulty, ...(this.opts.boss ? { boss: this.opts.boss } : {}), ...(this.opts.rng ? { rng: this.opts.rng } : {}) });
  }

  /** The waves of combat room `index`. */
  private plan(index: number, total?: number): RolledWave[] {
    const { def, rng } = this.opts;
    let waves: RolledWave[];
    if (def.rooms) {
      const r = def.rooms[Math.min(index, def.rooms.length - 1)]!;
      waves = r.waves.map((w) => ({ delay: w.delay, spawn: { ...w.spawn } }));
    } else {
      const roll = rollRoom(this.opts.chars, this.opts.tune, { threat: this.opts.threat ?? def.threat, room: index, ...(rng ? { rng } : {}) });
      this.rolledFamilies = roll.families;
      waves = roll.waves;
    }
    const { finale } = def;
    if (finale && total !== undefined && index === total - 2) {
      const last = waves[waves.length - 1]!;
      last.spawn[finale.germ] = Math.max(last.spawn[finale.germ] ?? 0, finale.count);
    }
    return waves;
  }

  /** The families the current room was rolled with (empty for authored rooms and boss rooms). */
  rolledFamilies: readonly string[] = [];
  /** How many germs the current combat room will spawn in all (0 for a boss room): the run's loot is split over them. */
  planned = 0;

  update(dt: number): void {
    const r = this.runner;
    if (!r) return;
    for (const cmd of r.update(dt, this.liveCount(), this.host.player())) {
      if (cmd.kind === 'telegraph') this.host.telegraph(cmd);
      else {
        const ch = this.host.spawn(cmd);
        ch.find(HealthComponent)?.scaleMax(cmd.hpMul);
        this.live.add(ch);
      }
    }
  }

  /** Germs of this room still alive, plus the ones the runner has yet to spawn (so the room never opens between waves). */
  alive(): number {
    if (!this.runner) return 0;
    return this.runner.cleared ? 0 : Math.max(1, this.liveCount());
  }

  private liveCount(): number {
    for (const ch of this.live) if (!ch.find(HealthComponent)?.alive) this.live.delete(ch);
    return this.live.size;
  }

  end(): void {
    for (const ch of this.live) this.host.despawn(ch);
    this.live.clear();
    this.runner = null;
  }
}
