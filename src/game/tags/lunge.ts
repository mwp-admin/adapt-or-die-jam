import { Vector2 } from 'three';
import { z } from 'zod';
import type { Character, TagBehaviour, TagContext, Vec3 } from '../../core';
import { InputComponent } from '../input/Input';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** What the lunge needs from the fight: who the enemies are and where. CombatWorld fits. */
export interface LungeWorld {
  enemiesOf(ch: Character): Character[];
  position(ch: Character): Vec3;
}

export const LungeData = z.strictObject({
  /** Horizontal speed toward the target. */
  speed: z.number().positive(),
  /** How far away a germ can be and still pull the lunge. */
  seekRange: z.number().positive(),
  /** Half-width in degrees of the cone around the aim direction. */
  seekAngle: z.number().min(0).max(180),
  /** Stop pushing once this close, so the swing lands instead of overshooting. */
  stopDistance: z.number().min(0).default(1),
});
export type LungeData = z.infer<typeof LungeData>;

interface Run {
  dir: Vector2;
  target: { x: number; z: number };
}

const runs = new WeakMap<TagContext<LungeData>, Run>();

/**
 * The `lunge` tag: on state start, find the nearest enemy inside the cone and
 * range around the aim direction, face it and push toward it while the state
 * runs. With no germ in the cone it does nothing. Velocity is physics state,
 * so there is nothing to restore in end().
 */
export function makeLungeTag(world: LungeWorld): TagBehaviour<LungeData> {
  return {
    schema: LungeData,
    start(ctx) {
      const mover = ctx.ch.get(MoverComponent);
      const aim = ctx.ch.find(InputComponent)?.axis('aim');
      const ref = aim && aim.lengthSq() > 1e-6 ? aim.clone().normalize() : mover.facing;
      const from = world.position(ctx.ch);
      const cos = Math.cos((ctx.data.seekAngle * Math.PI) / 180);
      let best: Run | null = null;
      let bestD = ctx.data.seekRange;
      for (const e of world.enemiesOf(ctx.ch)) {
        const pos = world.position(e);
        const dx = pos.x - from.x;
        const dz = pos.z - from.z;
        const d = Math.hypot(dx, dz);
        if (d > bestD || d < 1e-4) continue;
        if ((dx * ref.x + dz * ref.y) / d < cos) continue;
        bestD = d;
        best = { dir: new Vector2(dx / d, dz / d), target: pos };
      }
      if (!best) return;
      mover.facingAngle = Math.atan2(best.dir.x, best.dir.y);
      runs.set(ctx, best);
      push(ctx, best);
    },
    update(ctx) {
      const run = runs.get(ctx);
      if (run) push(ctx, run);
    },
    end(ctx) {
      runs.delete(ctx);
    },
  };
}

function push(ctx: TagContext<LungeData>, run: Run): void {
  const rb = ctx.ch.get(RigidbodyComponent);
  const p = rb.position;
  const dist = Math.hypot(run.target.x - p.x, run.target.z - p.z);
  const speed = dist <= ctx.data.stopDistance ? 0 : ctx.data.speed;
  rb.velocity.x = run.dir.x * speed;
  rb.velocity.z = run.dir.y * speed;
}
