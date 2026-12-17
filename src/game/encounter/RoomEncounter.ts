import type { Character, EncounterDef } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { EncounterRunner, type Point, type SpawnCmd, type TelegraphCmd } from './EncounterRunner';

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
}

export interface RoomEncounterOptions {
  def: EncounterDef;
  /** data/tuning/waves.json spawnMinDist and spawnTell */
  minDist: number;
  tell: number;
  difficulty: number;
  /** the rolled boss for the boss room (default: the encounter file's) */
  boss?: string;
  rng?: () => number;
}

/**
 * One room's fight, wired to the run scene's hooks: `start` on `onRoomStart`, `update(dt)` each tick, `alive()` for
 * `enemiesAlive`, `end()` on `onRoomEnd`. The schedule itself is the EncounterRunner; this only owns the live germs.
 * A boss room runs the boss alone at `bossSpawn`; rooms past the encounter's list reuse its last room.
 */
export class RoomEncounter {
  private runner: EncounterRunner | null = null;
  private live = new Set<Character>();

  constructor(private readonly host: EncounterHost, private readonly opts: RoomEncounterOptions) {}

  start(room: RoomInfo): void {
    this.end();
    const { def } = this.opts;
    const points = room.isBoss ? (room.bossSpawn ? [room.bossSpawn] : room.enemySpawns) : room.enemySpawns;
    if (points.length === 0 || (!room.isBoss && def.rooms.length === 0)) {
      this.runner = null; // nowhere to spawn: the room opens at once rather than soft-locking
      return;
    }
    const at = room.isBoss ? 'boss' : Math.min(room.index, def.rooms.length - 1);
    this.runner = new EncounterRunner(def, at, { points, minDist: room.isBoss ? 0 : this.opts.minDist, tell: this.opts.tell, difficulty: this.opts.difficulty, ...(this.opts.boss ? { boss: this.opts.boss } : {}), ...(this.opts.rng ? { rng: this.opts.rng } : {}) });
  }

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
