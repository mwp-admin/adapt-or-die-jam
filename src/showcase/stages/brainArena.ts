// Brain arena (atlas): the square diamond, low stone-block rim, brain-fold floor (lobe bump + glowing groove mask),
// two dendrite trees. Rough block-out from vex so the wiring shows something; atlas replaces the body, keeps the
// signature: read everything from `cfg` (stages/brain.json), return a StagePart.
import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial } from 'three';
import type { StageConfig, StagePart } from './index';

export function buildBrainArena(cfg: StageConfig): StagePart {
  const a = cfg.arena as unknown as { half: number; turnDeg: number; floorColor: string; voidColor: string; rim: { color: string; block: number; height: number } };
  const group = new Group();
  group.rotation.y = (a.turnDeg * Math.PI) / 180;
  const floor = new Mesh(new BoxGeometry(a.half * 2, 0.4, a.half * 2), new MeshStandardMaterial({ color: a.floorColor, roughness: 0.55 }));
  floor.position.y = -0.2;
  group.add(floor);

  const n = Math.round((a.half * 2) / a.rim.block);
  const blockGeo = new BoxGeometry(a.rim.block, a.rim.height, a.rim.block * 0.9);
  const blockMat = new MeshStandardMaterial({ color: new Color(a.rim.color), roughness: 0.9 });
  const rim = new InstancedMesh(blockGeo, blockMat, n * 4);
  const m = new Matrix4();
  let i = 0;
  for (let side = 0; side < 4; side++)
    for (let k = 0; k < n; k++) {
      const u = -a.half + (k + 0.5) * a.rim.block;
      const [x, z] = ([[u, -a.half], [a.half, u], [-u, a.half], [-a.half, -u]] as [number, number][])[side]!;
      m.makeRotationY((side * Math.PI) / 2).setPosition(x, a.rim.height / 2, z);
      rim.setMatrixAt(i++, m);
    }
  group.add(rim);

  return {
    group,
    dispose() {
      floor.geometry.dispose();
      (floor.material as MeshStandardMaterial).dispose();
      blockGeo.dispose();
      blockMat.dispose();
      rim.dispose();
    },
  };
}
