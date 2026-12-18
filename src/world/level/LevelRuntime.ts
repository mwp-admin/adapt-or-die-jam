import { Emitter } from '../../core/events';
import type { Box } from '../../scenes/collide';
import type { PhysicsWorld } from '../../game/physics/World';
import { box as aabb, type AABB } from '../../game/physics/World';
import { ChestSet, HazardField, type ChestBroken, type FloorField, type HazardHit, type Target } from '../rooms/extras';
import { chamberAt, type Chamber, type LevelDef } from './generate';
import { inBox } from '../rooms/geometry';
import { inRect } from './walls';

export type LevelEvents = {
  /** the player walked into a chamber (every time they cross in; `first` = the first time) */
  chamber: { chamber: Chamber; first: boolean };
  /** the boss chamber closed behind the player */
  sealed: null;
  /** the boss is dead: the exit pad is live */
  cleared: null;
  hazard: HazardHit;
  chest: ChestBroken;
};

/**
 * The logic of one generated level visit: which chamber the player is in, the boss seal, hazards, chests and the exit pad.
 * No germs here: `RunScene` spawns them from the level's slots; the boss's death calls `clear()`.
 */
export class LevelRuntime {
  readonly events = new Emitter<LevelEvents>();
  readonly hazards: HazardField;
  readonly chests: ChestSet;
  private _sealed = false;
  private _cleared = false;
  private current: string | null = null;
  private visited = new Set<string>();
  private owned: AABB[] = [];

  constructor(readonly level: LevelDef) {
    this.hazards = new HazardField(level.hazards);
    this.chests = new ChestSet(level.chests);
  }

  get sealed(): boolean {
    return this._sealed;
  }
  get cleared(): boolean {
    return this._cleared;
  }
  /** the chamber the player is in now (null in a corridor) */
  get chamber(): Chamber | null {
    return this.current ? this.level.chambers.find((c) => c.id === this.current) ?? null : null;
  }
  visitedChambers(): ReadonlySet<string> {
    return this.visited;
  }

  /** Call every tick with the player's position: chamber enter events, and the seal behind them in the boss chamber. */
  track(x: number, z: number): void {
    const c = chamberAt(this.level, x, z);
    const id = c?.id ?? null;
    if (id !== this.current) {
      this.current = id;
      if (c) {
        const first = !this.visited.has(c.id);
        this.visited.add(c.id);
        this.events.emit('chamber', { chamber: c, first });
      }
    }
    if (!this._sealed && inRect(this.level.sealRect, x, z)) this.seal();
  }

  /** Close the boss chamber's gate. Called by `track`, or by hand (tests, debug). */
  seal(): void {
    if (this._sealed) return;
    this._sealed = true;
    this.events.emit('sealed', null);
  }

  /** The boss is dead: the pad lights up. */
  clear(): void {
    if (this._cleared) return;
    this._cleared = true;
    this.events.emit('cleared', null);
  }

  stepHazards(dt: number, targets: readonly Target[]): void {
    for (const hit of this.hazards.step(dt, targets)) this.events.emit('hazard', hit);
  }

  floorAt(x: number, z: number, radius = 0): FloorField {
    return this.hazards.fieldAt(x, z, radius);
  }

  hitChests(x: number, z: number, radius: number, damage = 1): ChestBroken[] {
    const broken = this.chests.hit(x, z, radius, damage);
    for (const b of broken) this.events.emit('chest', b);
    return broken;
  }

  /** Everything solid right now: walls, obstacles, standing chests, and the gate once sealed. */
  solids(): { box: Box; h: number }[] {
    const lv = this.level;
    const out = lv.walls.map((w) => ({ box: w.box, h: w.height }));
    for (const o of lv.obstacles) out.push({ box: { x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2 }, h: o.h });
    for (const c of this.chests.solids()) out.push({ box: c.box, h: c.h });
    if (this._sealed) out.push({ box: lv.gate, h: lv.walls[0]?.height ?? 3.2 });
    return out;
  }

  colliders(): Box[] {
    return this.solids().map((s) => s.box);
  }

  /** Mirror the current solids into the combat physics world (replaces what this level added before). */
  syncPhysics(world: PhysicsWorld): void {
    world.boxes = world.boxes.filter((b) => !this.owned.includes(b));
    this.owned = this.solids().map(({ box: c, h }) => world.add(aabb(c.x, h / 2, c.z, c.hx * 2, h, c.hz * 2)));
  }

  /** True when the boss is dead and (x, z) is on the exit pad. */
  exitAt(x: number, z: number): boolean {
    return this._cleared && inBox(this.level.exitPad, x, z);
  }
}
