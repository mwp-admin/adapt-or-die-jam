// "Every collider has a visible mesh of the same footprint": for each solid, drop rays from above onto its footprint and see
// whether anything visible and taller than a floor tile is there. A solid with open floor above it is an invisible wall.
import { type Object3D, Raycaster, Vector3, type Mesh } from 'three';
import type { Box } from '../scenes/collide';

export interface FootprintCheck {
  box: Box;
  /** samples that hit visible geometry above `minHeight` / samples taken */
  seen: number;
  total: number;
}

const DOWN = new Vector3(0, -1, 0);
const SAMPLES = [-0.8, 0, 0.8];

/** The meshes that count as "visible": drawn, not a character, not the collider outlines themselves. */
export function visibleMeshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh & { isSkinnedMesh?: boolean };
    if (!m.isMesh || m.isSkinnedMesh) return;
    for (let a: Object3D | null = o; a; a = a.parent) if (!a.visible || a.name === 'colliders') return;
    out.push(m);
  });
  return out;
}

export function auditFootprints(root: Object3D, boxes: readonly Box[], minHeight = 0.3): FootprintCheck[] {
  root.updateMatrixWorld(true);
  const meshes = visibleMeshes(root);
  const rc = new Raycaster();
  const origin = new Vector3();
  return boxes.map((box) => {
    let seen = 0;
    let total = 0;
    for (const fx of SAMPLES)
      for (const fz of SAMPLES) {
        total++;
        rc.set(origin.set(box.x + fx * box.hx, 60, box.z + fz * box.hz), DOWN);
        const hit = rc.intersectObjects(meshes, false)[0];
        if (hit && hit.point.y > minHeight) seen++;
      }
    return { box, seen, total };
  });
}
