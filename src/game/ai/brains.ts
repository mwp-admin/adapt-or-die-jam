import { Vector2 } from 'three';
import { ActionController, type Character, type CharacterDef, type Content } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import type { AIInput } from '../input/AIInput';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** A brain only writes move/aim and presses buttons: the same slots the player uses. */
export type Brain = (ai: AIInput, dt: number) => void;
/** What a brain may read besides its own def: the live content (bosses, other characters). */
export interface BrainContext {
  content: () => Content;
}
export type BrainFactory = (self: Character, def: CharacterDef, combat: CombatWorld, ctx: BrainContext) => Brain;

const brains = new Map<string, BrainFactory>();
export function registerBrain(name: string, make: BrainFactory): void {
  brains.set(name, make);
}
/** A registered brain's factory by name (so a brain can wrap another: the leech is a chaser that latches). */
export function brainFactory(name: string): BrainFactory {
  const make = brains.get(name);
  if (!make) throw new Error(`no AI brain "${name}" (have ${brainNames().join(', ')})`);
  return make;
}
export function brainNames(): string[] {
  return [...brains.keys()];
}

/** Wires an AI character's brain from its `input.ai` name; params are read live from the def (hot reload). */
export function attachBrain(ai: AIInput, self: Character, def: CharacterDef, combat: CombatWorld, ctx: BrainContext = { content: () => { throw new Error('this brain needs content: pass a BrainContext'); } }): void {
  if (def.input === 'player') return;
  const make = brains.get(def.input.ai);
  if (!make) throw new Error(`character "${def.id}": no AI brain "${def.input.ai}" (have ${brainNames().join(', ')})`);
  const think = make(self, def, combat, ctx);
  const stop = new Vector2();
  ai.brain = (a, dt) => {
    if (self.tags.has('dead')) {
      a.setMove(stop);
      return;
    }
    think(a, dt);
  };
}

/** A numeric AI param from the character's `input` block, read live so hot reload retunes a running germ. */
export function param(def: CharacterDef, key: string, fallback: number): number {
  const v = def.input === 'player' ? undefined : def.input[key];
  return typeof v === 'number' ? v : fallback;
}

const move = new Vector2();
const aim = new Vector2();

/** Everything a brain needs about its target this tick (the returned `dir` is reused: copy it to keep it). */
export function senseTarget(self: Character, combat: CombatWorld): { dist: number; dir: Vector2; pos: { x: number; z: number } } | null {
  const me = self.get(RigidbodyComponent).position;
  const t = combat.nearestEnemy(self, me);
  if (!t) return null;
  const dx = t.pos.x - me.x;
  const dz = t.pos.z - me.z;
  const dist = Math.hypot(dx, dz);
  return { dist, dir: dist > 1e-6 ? aim.set(dx / dist, dz / dist) : aim.set(0, 1), pos: { x: t.pos.x, z: t.pos.z } };
}

/**
 * Runs at the target and bites when in range. The skill's own cooldown paces the attacks.
 * With `hurlRange` it also throws its `secondary` at a target between `hurlMinRange` (default 1.3 x the bite range) and `hurlRange`, every `hurlCooldown` s (the bacillus's line charge).
 */
registerBrain('chaser', (self, def, combat) => {
  let gap = 0;
  let hurlGap = 0;
  return (ai, dt) => {
    gap = Math.max(0, gap - dt);
    hurlGap = Math.max(0, hurlGap - dt);
    const t = senseTarget(self, combat);
    if (!t) return ai.setMove(move.set(0, 0));
    ai.setAim(t.dir);
    const range = param(def, 'attackRange', 2);
    ai.setMove(t.dist > range * 0.7 ? move.copy(t.dir) : move.set(0, 0));
    if (t.dist <= range && gap === 0) {
      ai.tap('primary');
      gap = param(def, 'attackCooldown', 1);
    } else if (t.dist > param(def, 'hurlMinRange', range * 1.3) && t.dist <= param(def, 'hurlRange', 0) && hurlGap === 0) {
      ai.tap('secondary');
      hurlGap = param(def, 'hurlCooldown', 6);
    }
  };
});

/** How far either side of "straight back from the target" a spitter may pick its next spot. */
const SPOT_SPREAD_RAD = 1.2;

/**
 * Picks a spot minRange..maxRange from the target (off to one side of its current bearing, inside `leash` of
 * the arena centre), walks there, stops and shoots, wherever the target is by then. Then picks the next spot.
 * Gives up walking after `walkTime` so a blocked path never stalls the shots. With `burstEvery` N, every Nth shot is its `secondary`.
 */
registerBrain('spitter', (self, def, combat) => {
  let gap = 0;
  let shots = 0;
  let walk = 0;
  let hasSpot = false;
  const spot = new Vector2();
  const ac = self.get(ActionController);
  return (ai, dt) => {
    gap = Math.max(0, gap - dt);
    const t = senseTarget(self, combat);
    if (!t) return ai.setMove(move.set(0, 0));
    // Mid-attack: keep facing the target. (Picking the next spot now would turn the tell, and the shot, toward it.)
    if (ac.current) {
      ai.setMove(move.set(0, 0));
      return ai.setAim(t.dir);
    }
    const me = self.get(RigidbodyComponent).position;
    if (!hasSpot) {
      const r = param(def, 'minRange', 8) + Math.random() * (param(def, 'maxRange', 12) - param(def, 'minRange', 8));
      const a = Math.atan2(-t.dir.y, -t.dir.x) + (Math.random() * 2 - 1) * SPOT_SPREAD_RAD;
      spot.set(me.x + t.dir.x * t.dist + Math.cos(a) * r, me.z + t.dir.y * t.dist + Math.sin(a) * r);
      const leash = param(def, 'leash', 15);
      if (spot.length() > leash) spot.setLength(leash);
      walk = param(def, 'walkTime', 2.5);
      hasSpot = true;
    }
    const dx = spot.x - me.x;
    const dz = spot.y - me.z;
    const away = Math.hypot(dx, dz);
    walk -= dt;
    if (away > 0.4 && walk > 0) {
      ai.setAim(move.set(dx / away, dz / away));
      return ai.setMove(move);
    }
    ai.setMove(move.set(0, 0));
    ai.setAim(t.dir);
    const v = self.get(RigidbodyComponent).velocity;
    if (gap === 0 && Math.hypot(v.x, v.z) < 0.3) {
      // every `burstEvery`th shot is the secondary (the fan), the rest the primary
      const every = param(def, 'burstEvery', 0);
      shots++;
      ai.tap(every > 0 && shots % every === 0 ? 'secondary' : 'primary');
      gap = param(def, 'attackCooldown', 2.8);
      hasSpot = false;
    }
  };
});
