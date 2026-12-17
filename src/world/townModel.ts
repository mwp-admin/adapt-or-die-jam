import type { Box, Circle } from '../scenes/collide';
import type { Interactable } from '../scenes/interactables';
import layout from '../scenes/town.layout.json';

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
 * Colliders never depend on a building's level: the footprint is identical at L0..L3.
 */
export function buildTownModel(l: TownLayout = layout): TownModel {
  const boxes: Box[] = l.buildings.map((b) => ({ x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2 }));
  const circles: Circle[] = [
    { x: l.tree.x, z: l.tree.z, r: l.tree.radius },
    { x: l.npc.x, z: l.npc.z, r: l.npc.radius },
  ];
  for (const r of l.rubble) {
    if (r.kind === 'rock') circles.push({ x: r.x, z: r.z, r: r.r ?? 0.7 });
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
