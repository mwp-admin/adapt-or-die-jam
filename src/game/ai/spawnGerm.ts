import type { Vector3 } from 'three';
import type { CharacterDef, Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { AIInput } from '../input/AIInput';
import type { PhysicsWorld } from '../physics/World';
import { type Body, type LiveContent, spawnCharacter } from '../spawn';
import { attachBrain } from './brains';

/** A character driven by its `input.ai` brain, registered in the combat world. */
export function spawnGerm(def: CharacterDef, store: LiveContent, registry: Registry, world: PhysicsWorld, at: Vector3, combat: CombatWorld): Body {
  const input = new AIInput();
  const body = spawnCharacter(def, store, registry, input, world, at, combat);
  attachBrain(input, body.ch, def, combat, { content: () => store.content });
  combat.add(body.ch);
  return body;
}
