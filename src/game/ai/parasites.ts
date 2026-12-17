import { Vector2, Vector3 } from 'three';
import { ActionController, type Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { StatusComponent } from '../effects/status';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { type Brain, brainFactory, param, registerBrain } from './brains';

/** The slow a latched leech puts on its host, refreshed each tick so it ends the tick after the leech lets go. */
const LATCH_STATUS = 'latched';
/** How long the slow outlasts one refresh (it is re-applied every tick). */
const LATCH_REFRESH = 0.2;
/** Seconds between drain ticks. */
const DRAIN_TICK = 0.5;
/** How hard a leech is thrown off when it lets go. */
const SHAKE_KNOCK = 7;

const at = new Vector3();
const stop = new Vector2();

/**
 * Parasite swarm: runs the chaser's brain (walk up, telegraph, lunge-bite) and when its bite lands it LATCHES: it rides the
 * target's position, draining `drain` HP per second and slowing the target to `latchSlow` x speed. It lets go when the target
 * dashes (its skill id is `shakeOff`, default "dash"), when it is hurt, when the target dies, or after `latchTime` s.
 * Params: drain, latchSlow, latchTime, shakeOff; plus the chaser's (attackRange, attackCooldown).
 */
registerBrain('leech', (self, def, combat, ctx) => {
  const chase = brainFactory('chaser')(self, def, combat, ctx);
  let host: Character | null = null;
  let age = 0;
  let tick = 0;
  const angle = Math.random() * Math.PI * 2;

  const release = (shaken: boolean): void => {
    if (!host) return;
    const was = host;
    host = null;
    was.find(StatusComponent)?.cancel(LATCH_STATUS);
    if (shaken) {
      const a = was.get(RigidbodyComponent).position;
      const b = self.get(RigidbodyComponent);
      const dx = b.position.x - a.x;
      const dz = b.position.z - a.z;
      const d = Math.hypot(dx, dz) || 1;
      b.shove({ x: dx / d, z: dz / d }, SHAKE_KNOCK);
    }
  };
  self.events.on('hitTarget', ({ target }) => {
    if (host || !target.find(HealthComponent)?.alive) return;
    host = target;
    age = 0;
    tick = 0;
  });
  // anything that hurts the leech pries it off
  self.events.on('damaged', () => release(false));

  const brain: Brain = (ai, dt) => {
    if (!host) return chase(ai, dt);
    const h = host.find(HealthComponent);
    const shakeOff = (typeof def.input === 'object' && typeof def.input.shakeOff === 'string' ? def.input.shakeOff : 'dash');
    if (!h?.alive) return release(false);
    if (host.find(ActionController)?.current?.id === shakeOff) return release(true);
    age += dt;
    if (age >= param(def, 'latchTime', 8)) return release(true);
    const hrb = host.get(RigidbodyComponent);
    const rb = self.get(RigidbodyComponent);
    at.set(hrb.position.x + Math.cos(angle) * 0.5, hrb.position.y, hrb.position.z + Math.sin(angle) * 0.5);
    rb.teleport(at);
    rb.velocity.set(0, 0, 0);
    ai.setMove(stop);
    const status = host.find(StatusComponent) ?? host.add(new StatusComponent());
    status.apply(LATCH_STATUS, LATCH_REFRESH, 0, self, param(def, 'latchSlow', 0.7));
    tick += dt;
    while (tick >= DRAIN_TICK) {
      tick -= DRAIN_TICK;
      h.damage(param(def, 'drain', 3) * DRAIN_TICK, { source: self, dir: { x: 0, z: 0 }, tags: ['status', 'dot', 'drain'] });
    }
  };
  return brain;
});
