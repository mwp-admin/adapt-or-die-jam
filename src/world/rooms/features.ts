// Incursion features: which optional pieces of a room template appear on this visit. Pure data filtering.
import { HAZARD_FEATURE, type RoomDef } from './schema';

/**
 * The room as this incursion plays it: hazards whose feature isn't listed and obstacles tagged with an unlisted
 * feature are dropped. Untagged obstacles are the template's base layout and always stay.
 * `features` undefined = everything on (tests, tools).
 */
export function resolveRoom(room: RoomDef, features: readonly string[] | undefined): RoomDef {
  if (!features) return room;
  const on = new Set(features);
  return {
    ...room,
    obstacles: room.obstacles.filter((o) => !o.feature || on.has(o.feature)),
    hazards: room.hazards.filter((h) => on.has(HAZARD_FEATURE[h.kind])),
  };
}
