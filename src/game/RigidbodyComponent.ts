import { Vector3 } from 'three';
import { Component } from '../core';
import type { AABB, PhysicsWorld } from './physics/World';
import type { MovementStats } from './stats';

const EPS = 1e-4;

/**
 * Kinematic body: the only thing that moves a character. Everyone else writes
 * `velocity`. `position` is the bottom-centre (feet).
 * Emits `landed {fallHeight}` and `hitWall` on ch.events. Keeps the status tags
 * `grounded` (held for coyoteTime after leaving a ledge) and `airborne`.
 */
export class RigidbodyComponent extends Component {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  /** Previous tick position, for render interpolation. */
  readonly prevPosition = new Vector3();
  /** Set via ch.overrides only (state `gravity`). */
  gravityScale = 1;
  /** Blocking against other characters (level geometry always collides). */
  collide = true;
  /** Physically standing on something this tick (no coyote). */
  grounded = false;
  /** Seconds since the body last stood on something (spawns count as long ago: no coyote). */
  airTime = Infinity;
  /** Outward normal (XZ) of the last wall hit. */
  readonly wallNormal = new Vector3();
  /** Horizontal speed going into the last wall hit. */
  wallSpeed = 0;

  /** The running knockback shove (see `shove`). */
  private knock = { x: 0, z: 0, speed: 0, t: 0, time: 0 };
  private apexY = 0;
  private touchingWall = false;
  private groundedTag: (() => void) | null = null;
  private airborneTag: (() => void) | null = null;

  constructor(
    private world: PhysicsWorld,
    readonly stats: MovementStats,
  ) {
    super();
  }

  get radius(): number {
    return this.stats.radius;
  }
  get height(): number {
    return this.stats.height;
  }

  override onAdded(): void {
    this.prevPosition.copy(this.position);
    this.apexY = this.position.y;
    this.syncTags();
  }

  override onRemoved(): void {
    this.groundedTag?.();
    this.airborneTag?.();
    this.groundedTag = this.airborneTag = null;
  }

  teleport(p: Vector3): void {
    this.position.copy(p);
    this.prevPosition.copy(p);
    this.apexY = p.y;
    this.grounded = false;
    this.airTime = Infinity;
  }

  /**
   * Knockback: covers `dist` metres along `dir` in `stats.knockTime`, fast first and easing out,
   * then stops dead. Owns horizontal velocity while it runs; a new hit restarts it.
   */
  shove(dir: { x: number; z: number }, dist: number): void {
    const time = Math.max(0.01, this.stats.knockTime);
    const len = Math.hypot(dir.x, dir.z);
    if (dist <= 0 || len < 1e-6) return;
    // Speed falls linearly to 0 over `time`, so start at 2·dist/time to cover `dist`.
    this.knock = { x: dir.x / len, z: dir.z / len, speed: (2 * dist) / time, t: 0, time };
  }

  override update(dt: number): void {
    const { gravity, fallGravityMul, maxFallSpeed } = this.stats;
    this.prevPosition.copy(this.position);
    const v = this.velocity;

    const k = this.knock;
    if (k.t < k.time) {
      k.t += dt;
      const s = k.speed * Math.max(0, 1 - (k.t - dt / 2) / k.time);
      v.x = k.x * s;
      v.z = k.z * s;
      if (k.t >= k.time) v.x = v.z = 0;
    }

    const g = gravity * this.gravityScale * (v.y < 0 ? fallGravityMul : 1);
    v.y = Math.max(v.y - g * dt, -maxFallSpeed);

    const wasGrounded = this.grounded;
    this.grounded = this.moveY(v.y * dt);

    const normal = scratchNormal.set(0, 0, 0);
    const speed = Math.hypot(v.x, v.z);
    const hitX = this.moveHorizontal('x', v.x * dt, normal);
    const hitZ = this.moveHorizontal('z', v.z * dt, normal);

    if (this.grounded) this.airTime = 0;
    else {
      if (wasGrounded) this.apexY = this.position.y;
      this.airTime += dt;
      this.apexY = Math.max(this.apexY, this.position.y);
    }
    this.syncTags();

    if (this.grounded && !wasGrounded) {
      this.ch.events.emit('landed', { fallHeight: Math.max(0, this.apexY - this.position.y) });
    }
    const hitWall = hitX || hitZ;
    if (hitWall && !this.touchingWall) {
      this.wallNormal.copy(normal).normalize();
      this.wallSpeed = speed;
      this.ch.events.emit('hitWall', {});
    }
    this.touchingWall = hitWall;
  }

  /** Grounded, or walked off a ledge (not jumped) less than coyoteTime ago. */
  private get groundedForTags(): boolean {
    if (this.grounded) return true;
    return this.velocity.y <= 0 && this.airTime <= this.stats.coyoteTime;
  }

  private syncTags(): void {
    const on = this.groundedForTags;
    if (on && !this.groundedTag) {
      this.groundedTag = this.ch.tags.add('grounded');
      this.airborneTag?.();
      this.airborneTag = null;
    } else if (!on && !this.airborneTag) {
      this.airborneTag = this.ch.tags.add('airborne');
      this.groundedTag?.();
      this.groundedTag = null;
    }
  }

  private bounds(out: AABB): AABB {
    const p = this.position;
    const r = this.radius;
    out.min.set(p.x - r, p.y, p.z - r);
    out.max.set(p.x + r, p.y + this.height, p.z + r);
    return out;
  }

  private overlapping(): AABB[] {
    const b = this.bounds(scratchBox);
    return this.world.boxes.filter(
      (o) =>
        b.min.x < o.max.x - EPS && b.max.x > o.min.x + EPS &&
        b.min.y < o.max.y - EPS && b.max.y > o.min.y + EPS &&
        b.min.z < o.max.z - EPS && b.max.z > o.min.z + EPS,
    );
  }

  /** Returns true when the move ended on a floor. */
  private moveY(dy: number): boolean {
    const p = this.position;
    p.y += dy;
    let onFloor = false;
    for (const o of this.overlapping()) {
      if (dy <= 0) {
        p.y = o.max.y;
        onFloor = true;
      } else {
        p.y = o.min.y - this.height;
      }
      this.velocity.y = 0;
    }
    const floor = this.world.groundY;
    if (floor !== null && p.y <= floor) {
      p.y = floor;
      if (this.velocity.y < 0) this.velocity.y = 0;
      onFloor = true;
    }
    return onFloor;
  }

  private moveHorizontal(axis: 'x' | 'z', d: number, normal: Vector3): boolean {
    if (d === 0) return false;
    const p = this.position;
    p[axis] += d;
    let hit = false;
    for (const o of this.overlapping()) {
      if (d > 0) {
        p[axis] = o.min[axis] - this.radius;
        normal[axis] -= 1;
      } else {
        p[axis] = o.max[axis] + this.radius;
        normal[axis] += 1;
      }
      this.velocity[axis] = 0;
      hit = true;
    }
    return hit;
  }
}

const scratchBox: AABB = { min: new Vector3(), max: new Vector3() };
const scratchNormal = new Vector3();
