import { Emitter } from '../../core/events';
import type { Box } from '../../scenes/collide';
import type { PhysicsWorld } from '../../game/physics/World';
import { box as aabb, type AABB } from '../../game/physics/World';
import { doorPlug, exitZone, inBox, wallSegments } from './geometry';
import { ChestSet, HazardField, type ChestBroken, type FloorField, type HazardHit, type Target } from './extras';
import type { DoorDef, RoomDef } from './schema';

export type RoomEvents = { cleared: null; doors: boolean; hazard: HazardHit; chest: ChestBroken };

/**
 * The logic of one room visit: doors are locked until the room is cleared, then the exit can be taken.
 * It doesn't know about germs. Whoever spawns them calls `clear()` when the last one is dead.
 */
export class RoomRuntime {
  readonly events = new Emitter<RoomEvents>();
  private _locked = true;
  private owned: AABB[] = [];
  readonly hazards: HazardField;
  readonly chests: ChestSet;

  constructor(readonly room: RoomDef) {
    this.hazards = new HazardField(room.hazards);
    this.chests = new ChestSet(room.chests);
  }

  /** Tick the floor hazards; each hurt emits `hazard`. Whoever owns the target's HP listens. */
  stepHazards(dt: number, targets: readonly Target[]): void {
    for (const hit of this.hazards.step(dt, targets)) this.events.emit('hazard', hit);
  }

  /** Gust push and traction under (x, z), for whoever moves the target. */
  floorAt(x: number, z: number, radius = 0): FloorField {
    return this.hazards.fieldAt(x, z, radius);
  }

  /** A strike landed around (x, z). Breaks chests in reach (emits `chest`, frees their space). Returns what broke. */
  hitChests(x: number, z: number, radius: number, damage = 1): ChestBroken[] {
    const broken = this.chests.hit(x, z, radius, damage);
    for (const b of broken) this.events.emit('chest', b);
    return broken;
  }

  get locked(): boolean {
    return this._locked;
  }
  get cleared(): boolean {
    return !this._locked;
  }

  lock(): void {
    if (this._locked) return;
    this._locked = true;
    this.events.emit('doors', true);
  }

  /** Last germ dead (or nothing to kill): open the doors. */
  clear(): void {
    if (!this._locked) return;
    this._locked = false;
    this.events.emit('doors', false);
    this.events.emit('cleared', null);
  }

  /** Everything solid right now: walls, obstacles, and a plug in every door while locked. */
  solids(): { box: Box; h: number }[] {
    const out = wallSegments(this.room).map((w) => ({ box: w.box, h: w.height }));
    for (const o of this.room.obstacles) out.push({ box: { x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2 }, h: o.h });
    for (const c of this.chests.solids()) out.push({ box: c.box, h: c.h });
    if (this._locked) for (const d of this.room.doors) out.push({ box: doorPlug(this.room, d), h: this.room.wallHeight });
    return out;
  }

  /** XZ boxes for the block-out mover. */
  colliders(): Box[] {
    return this.solids().map((s) => s.box);
  }

  /** Mirror the current solids into the combat physics world (replaces what this room added before). */
  syncPhysics(world: PhysicsWorld): void {
    world.boxes = world.boxes.filter((b) => !this.owned.includes(b));
    this.owned = this.solids().map(({ box: c, h }) => world.add(aabb(c.x, h / 2, c.z, c.hx * 2, h, c.hz * 2)));
  }

  /** The exit door the player is standing in, once the room is cleared. */
  exitAt(x: number, z: number): DoorDef | null {
    if (this._locked) return null;
    return this.room.doors.find((d) => d.role === 'exit' && inBox(exitZone(this.room, d), x, z)) ?? null;
  }
}
