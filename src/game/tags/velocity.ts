import { Vector2 } from 'three';
import { z } from 'zod';
import type { Character, TagBehaviour, TagContext } from '../../core';
import { InputComponent } from '../input/Input';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** DATA_FORMAT §5 `velocity` tag data. Only the listed axes are set. */
export const VelocityData = z.strictObject({
  forward: z.number().optional(),
  up: z.number().optional(),
  down: z.number().optional(),
  dir: z.enum(['move', 'aim', 'facing', 'target']).optional(),
  /** Re-apply every tick instead of one impulse at start. */
  hold: z.boolean().optional(),
  /** With `hold`: pick `dir` again every tick instead of keeping the first (a burrower homing on its target). */
  follow: z.boolean().optional(),
  /** Cap horizontal speed when the state ends, so a burst does not coast. A number, or `moveSpeed`. */
  exitSpeed: z.union([z.number(), z.literal('moveSpeed')]).optional(),
});
export type VelocityData = z.infer<typeof VelocityData>;

/** Unit XZ direction per state run, chosen at start and kept for the whole state. */
const dirs = new WeakMap<TagContext<VelocityData>, Vector2>();

/**
 * The `velocity` behaviour tag (`move` falls back to facing). It writes velocity
 * only, which is physics state rather than a component setting, so there is
 * nothing to restore in end().
 */
export const velocityTag: TagBehaviour<VelocityData> = {
  schema: VelocityData,
  start(ctx) {
    const dir = new Vector2();
    dirs.set(ctx, dir);
    pickDirection(ctx.ch, ctx.data.dir ?? 'move', dir);
    apply(ctx.ch, ctx.data, dir);
  },
  update(ctx) {
    const dir = dirs.get(ctx);
    if (ctx.data.hold && dir) {
      if (ctx.data.follow) pickDirection(ctx.ch, ctx.data.dir ?? 'move', dir);
      apply(ctx.ch, ctx.data, dir);
    }
  },
  end(ctx) {
    dirs.delete(ctx);
    const cap = ctx.data.exitSpeed;
    if (cap === undefined) return;
    const rb = ctx.ch.get(RigidbodyComponent);
    const max = cap === 'moveSpeed' ? rb.stats.moveSpeed : cap;
    const v = rb.velocity;
    const speed = Math.hypot(v.x, v.z);
    if (speed > max) {
      v.x *= max / speed;
      v.z *= max / speed;
    }
  },
};

/** The direction a running velocity tag picked (for tests and the debug panel). */
export function velocityDir(ctx: TagContext<VelocityData>): Vector2 | undefined {
  return dirs.get(ctx);
}

function apply(ch: Character, data: VelocityData, dir: Vector2): void {
  const v = ch.get(RigidbodyComponent).velocity;
  if (data.forward !== undefined) {
    v.x = dir.x * data.forward;
    v.z = dir.y * data.forward;
  }
  if (data.up !== undefined) v.y = data.up;
  if (data.down !== undefined) v.y = -data.down;
}

function pickDirection(ch: Character, mode: NonNullable<VelocityData['dir']>, out: Vector2): void {
  const input = ch.find(InputComponent);
  const facing = ch.get(MoverComponent).facing;
  let src: Vector2 = facing;
  if (input && mode === 'move' && input.axis('move').lengthSq() > 1e-4) src = input.axis('move');
  else if (input && (mode === 'aim' || mode === 'target')) src = input.axis('aim');
  out.copy(src);
  if (out.lengthSq() < 1e-8) out.copy(facing);
  out.normalize();
}
