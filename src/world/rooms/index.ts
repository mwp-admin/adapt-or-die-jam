// Public API of the run-room layer. Import from 'src/world/rooms'.
export { loadWorld, formatWorldError, type WorldContent, type WorldError } from './loader';
export { planRun, pickSpawns, RunFlow } from './plan';
export { RoomView, applyBiome, applyLighting, rigBase, type RigBase } from './RoomView';
export { RoomRuntime } from './RoomRuntime';
export { doorPos, doorPlug, exitZone, wallSegments, roomCamera, inBox } from './geometry';
export type { RoomDef, BiomeDef, DoorDef, ObstacleDef, HazardDef, ChestDef } from './schema';
export { worldFiles } from './dataFiles';
export { HazardField, ChestSet, type Target, type HazardHit, type ChestBroken, type FloorField } from './extras';
export { resolveRoom } from './features';
export { FEATURES, HAZARD_FEATURE, type FeatureId } from './schema';
export { buildEnvRoom, type EnvRoom } from './envRoom';
export { placeDecor, buildDecor, type DecorSpot } from './decor';
