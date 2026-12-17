import { z } from 'zod';
import type { Registry } from '../../core';
import { type FaceMode, MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { type LungeWorld, makeLungeTag } from './lunge';
import { velocityTag } from './velocity';

const FACE = z.enum(['aim', 'move', 'target', 'lock']);

/**
 * Movement tag behaviours. The state fields `steer`/`gravity`/`face` arrive as
 * tags of the same name; all of them change components only through ctx.scope,
 * so End restores them whatever ended the state.
 */
export function registerMovementTags(reg: Registry, world: LungeWorld): void {
  reg.registerTag<number>('steer', {
    schema: z.number().min(0).max(1),
    start: (c) => c.scope.override(c.ch.get(MoverComponent), { steer: c.data }),
  });
  reg.registerTag<number>('gravity', {
    schema: z.number(),
    start: (c) => c.scope.override(c.ch.get(RigidbodyComponent), { gravityScale: c.data }),
  });
  reg.registerTag<FaceMode>('face', {
    schema: FACE,
    start: (c) => c.scope.override(c.ch.get(MoverComponent), { face: c.data }),
  });
  reg.registerTag('velocity', velocityTag);
  reg.registerTag('lunge', makeLungeTag(world));
}
