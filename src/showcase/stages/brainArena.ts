// Brain arena (atlas): the square diamond, low stone-block rim, brain-fold floor (lobe bump + glowing groove mask),
// two dendrite trees. The look data (floorFolds, rimBlocks, trees) is the Brain biome's, so the showcase and the
// in-game Brain match; this stage config only sets the size, the turn and where the trees stand (world metres).
import { Group, Mesh, PlaneGeometry } from 'three';
import { buildRim, buildTrees, foldsMaterial, rimChunks } from '../../world/rooms/brainLook';
import { worldFiles } from '../../world/rooms/dataFiles';
import { Biome } from '../../world/rooms/schema';
import type { StageConfig, StagePart } from './index';

const biome = Biome.parse(worldFiles[Object.keys(worldFiles).find((k) => k.endsWith('/biomes/brain.json'))!]);

export function buildBrainArena(cfg: StageConfig): StagePart {
  const a = cfg.arena as unknown as { half: number; turnDeg: number; rim: { height: number; thickness: number } };
  const folds = biome.floorFolds!;
  const rimDef = biome.rimBlocks!;
  const group = new Group();

  const arena = new Group();
  arena.rotation.y = (a.turnDeg * Math.PI) / 180;
  const floor = new Mesh(new PlaneGeometry(a.half * 2, a.half * 2), foldsMaterial(folds, a.half, a.half));
  floor.rotation.x = -Math.PI / 2;
  arena.add(floor);
  const t = a.rim.thickness;
  const h = a.half;
  const walls = [
    { x: 0, z: -h - t / 2, hx: h + t, hz: t / 2 },
    { x: 0, z: h + t / 2, hx: h + t, hz: t / 2 },
    { x: h + t / 2, z: 0, hx: t / 2, hz: h },
    { x: -h - t / 2, z: 0, hx: t / 2, hz: h },
  ];
  const rim = buildRim(rimChunks(walls, rimDef), a.rim.height, rimDef);
  arena.add(rim);
  group.add(arena);

  // trees stand in world space (screen left/right), not in the turned arena
  const trees = buildTrees(
    cfg.trees.map((tr, i) => ({ ...(biome.trees[i % biome.trees.length]!), at: [tr.x, tr.z] as [number, number], height: tr.height })),
    { halfX: 1, halfZ: 1 },
  );
  group.add(trees);

  return {
    group,
    dispose() {
      floor.geometry.dispose();
      const m = floor.material as Mesh['material'] & { map?: { dispose(): void }; emissiveMap?: { dispose(): void }; bumpMap?: { dispose(): void }; dispose(): void };
      m.map?.dispose();
      m.emissiveMap?.dispose();
      m.bumpMap?.dispose();
      m.dispose();
      for (const o of [rim, ...rim.children, ...trees.children] as Mesh[]) {
        o.geometry.dispose();
        (o.material as { dispose(): void }).dispose();
      }
    },
  };
}
