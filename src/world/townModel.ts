import type { Box, Circle } from '../scenes/collide';
import type { Interactable } from '../scenes/interactables';
import layout from '../scenes/town.layout.json';
import { buildingSolids } from './buildingSolids';

export type TownLayout = typeof layout;
export type BuildingSpec = TownLayout['buildings'][number];

/** An E spot, before the scene attaches behaviour. `id` is 'tree', 'npc' or a building id. */
export type Spot = Omit<Interactable, 'onInteract'>;

export interface TownModel {
  boxes: Box[];
  circles: Circle[];
  spots: Spot[];
}

export const MAX_LEVEL = 3;

export function clampLevel(n: number): number {
  return Math.max(0, Math.min(MAX_LEVEL, Math.floor(Number.isFinite(n) ? n : 0)));
}

/**
 * Everything the player can bump into or press E on, derived from the layout.
 * A building blocks exactly what its current look shows (buildingSolids): the broken walls of a ruin, the posts of a
 * frame, the whole body once built. Unbuilt plots can be walked into.
 */
export function buildTownModel(l: TownLayout = layout, levelOf: (id: string) => number = () => 0): TownModel {
  const boxes: Box[] = [];
  for (const b of l.buildings) {
    for (const s of buildingSolids(b, levelOf(b.id))) {
      if (s.kind === 'box') boxes.push({ x: b.x + s.x, z: b.z + s.z, hx: s.hx, hz: s.hz });
    }
  }
  const circles: Circle[] = [
    { x: l.tree.x, z: l.tree.z, r: l.tree.radius },
    { x: l.npc.x, z: l.npc.z, r: l.npc.radius },
  ];
  for (const b of l.buildings) {
    for (const s of buildingSolids(b, levelOf(b.id))) if (s.kind === 'circle') circles.push({ x: b.x + s.x, z: b.z + s.z, r: s.r });
  }
  for (const r of l.rubble) {
    // a rock is a coarse icosahedron: it blocks as the circle inside it
    if (r.kind === 'rock') circles.push({ x: r.x, z: r.z, r: (r.r ?? 0.7) * 0.8 });
    // Rubble walls are rotated a few degrees at most; the AABB is close enough for a ruined edge.
    else boxes.push({ x: r.x, z: r.z, hx: (r.w ?? 1) / 2, hz: (r.d ?? 1) / 2 });
  }
  const spots: Spot[] = [
    { id: 'tree', label: 'Bloodstream Tree', x: l.tree.x, z: l.tree.z, radius: l.tree.radius + 2.5 },
    { id: 'npc', label: 'Dying cell', x: l.npc.x, z: l.npc.z, radius: l.npc.interactRadius },
    ...l.buildings.map((b) => ({ id: b.id, label: b.name, x: b.door.x, z: b.door.z, radius: b.interactRadius })),
  ];
  return { boxes, circles, spots };
}
