import type { Vector3 } from 'three';
import { ActionController, Adaptations, Character, type CharacterDef, type ContentStore, type Registry, Reactions, SlotController } from '../core';
import type { CombatWorld } from './combat/CombatWorld';
import { HealthComponent } from './combat/HealthComponent';
import { HitstopComponent } from './combat/HitstopComponent';
import type { InputComponent } from './input/Input';
import { MoverComponent } from './MoverComponent';
import type { PhysicsWorld } from './physics/World';
import { RigidbodyComponent } from './RigidbodyComponent';
import { movementStats } from './stats';

export interface Body {
  ch: Character;
  input: InputComponent;
  ad: Adaptations;
  ac: ActionController;
  mover: MoverComponent;
  rb: RigidbodyComponent;
}

/** The store as far as spawning needs it. */
export type LiveContent = Pick<ContentStore, 'content' | 'onChange'>;

/** Builds a character in tick order: input → adaptations → slots → actions → Mover → Rigidbody. */
export function spawnCharacter(
  def: CharacterDef,
  store: LiveContent,
  registry: Registry,
  input: InputComponent,
  world: PhysicsWorld,
  at: Vector3,
  combat: CombatWorld,
): Body {
  const ch = new Character(def.id);
  for (const t of def.tags) ch.tags.add(t);
  ch.add(input);
  const ad = ch.add(new Adaptations({ store, def, registry, world: combat }));
  ch.add(new SlotController({ input, source: ad, registry, spawn: ad.spawn, inputBuffer: store.content.config.inputBuffer }));
  const health = ch.add(new HealthComponent(def.team, def.stats.maxHp ?? 1));
  health.poise = def.stats.poise ?? 0;
  health.resist = def.resist;
  ch.add(new HitstopComponent());
  const ac = ch.add(new ActionController());
  ch.add(new Reactions({ reactions: () => def.reactions, source: ad, registry, spawn: ad.spawn }));
  const mover = ch.add(new MoverComponent());
  const rb = new RigidbodyComponent(world, movementStats(def));
  rb.teleport(at);
  ch.add(rb);
  // Hot reload: the source reads the def's slots, so point it at the new def, and refresh the movement numbers in place.
  store.onChange((c) => {
    const next = c.characters.get(def.id);
    if (!next) return;
    Object.assign(def, next);
    Object.assign(rb.stats, movementStats(next));
    health.poise = next.stats.poise ?? 0;
    health.resist = next.resist;
  });
  return { ch, input, ad, ac, mover, rb };
}
