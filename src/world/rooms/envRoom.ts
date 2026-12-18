// One whole environment look for the showcase Scene: a biome's own room (or its boss arena), tinted and dressed, plus the light/fog grade.
import type { AmbientLight, DirectionalLight, Light, Scene } from 'three';
import { resolveRoom } from './features';
import { applyBiome, RoomView } from './RoomView';
import type { BiomeDef, RoomDef } from './schema';
import type { WorldContent } from './loader';

export interface EnvRoom {
  biome: BiomeDef;
  /** the room as shown: hazards and obstacles already filtered to the biome's features */
  room: RoomDef;
  view: RoomView;
  /** set the scene's background, fog, ambient and sun to this biome. `ambient` can be an ambient or hemisphere light. */
  grade(scene: Scene, ambient: AmbientLight | Light, sun: DirectionalLight): void;
  /** remove from its parent and free the meshes */
  dispose(): void;
}

/** `variant 'room'` = the biome's showcase room, `'boss'` = its boss arena. Doors are left open (this is for looking, not playing). */
export function buildEnvRoom(world: WorldContent, biomeId: string, variant: 'room' | 'boss' = 'room'): EnvRoom {
  const biome = world.biomes.get(biomeId);
  if (!biome) throw new Error(`unknown biome "${biomeId}"`);
  if (!biome.showcase) throw new Error(`biome "${biomeId}" has no showcase block`);
  const id = variant === 'boss' ? biome.showcase.boss : biome.showcase.room;
  const template = world.rooms.get(id);
  if (!template) throw new Error(`unknown room "${id}"`);
  const resolved = resolveRoom(template, biome.showcase.features);
  const room = biome.showcase.closed ? { ...resolved, doors: [] } : resolved;
  const view = new RoomView(room, biome);
  view.setLocked(false);
  return {
    biome,
    room,
    view,
    grade: (scene, ambient, sun) => applyBiome(scene, biome, ambient, sun),
    dispose: () => view.dispose(),
  };
}
