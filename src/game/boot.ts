import { ContentStore, formatError, missingBehaviours, Registry } from '../core';
import { dataFiles } from '../core/content/dataFiles';
import { CombatWorld, type FeelSink } from './combat/CombatWorld';
import { registerCombatEffects } from './effects';
import { registerCharge } from './tags/charge';
import { registerMovementTags } from './tags/movement';

export interface Game {
  store: ContentStore;
  registry: Registry;
  combat: CombatWorld;
}

const SILENT: FeelSink = { shake() {}, vfx() {}, fx() {}, sfx() {} };

/** A registry holding every tag behaviour and effect type the game ships. */
export function registerGameplay(registry: Registry, combat: CombatWorld): Registry {
  registerMovementTags(registry, combat);
  registerCombatEffects(registry, combat);
  registerCharge(registry);
  return registry;
}

/**
 * Loads data/, builds the registry and the combat world, and throws if the data is invalid or names an effect or tag
 * that nothing implements. `feel` is where shake/vfx/fx/sfx go (the renderer); omit it for a silent world.
 * `files` is for tests and hot reload; the browser bundle's data/ is the default.
 */
export function bootGame(feel: FeelSink = SILENT, files: Record<string, unknown> = dataFiles): Game {
  const combat = new CombatWorld(feel);
  const registry = registerGameplay(new Registry(), combat);
  const { store, errors } = ContentStore.load(files);
  if (!store) throw new Error(`data/ failed to load:\n${errors.map(formatError).join('\n')}`);
  const bad = [
    ...store.requireEffectTypes(registry.effects.keys()).map(formatError),
    ...missingBehaviours(store.content, registry.tags.keys()),
  ];
  if (bad.length) throw new Error(`data/ does not match the code:\n${bad.join('\n')}`);
  combat.cues = store.content.tuning.cues;
  return { store, registry, combat };
}
