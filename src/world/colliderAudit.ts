// Debug/test tool: does every collider have a visible mesh of the same footprint, and does every blocking mesh have a collider?
// Casts rays straight down through the meshes of a scene and compares what they find with the colliders. No rendering needed.
import { DoubleSide, Raycaster, Vector3, type Material, type Mesh, type Object3D, type Side } from 'three';
import type { Box, Circle } from '../scenes/collide';

export interface Colliders {
  boxes: readonly Box[];
  circles: readonly Circle[];
}

export interface AuditArea {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface AuditResult {
  /** sample step, m */
  cell: number;
  /** collider footprint with no blocking mesh under it: the "invisible wall" */
  invisible: { x: number; z: number }[];
  /** a blocking mesh with no collider: walk-through scenery that looks solid */
  walkThrough: { x: number; z: number }[];
  /** every sample that has a collider / a blocking mesh, for drawing */
  collider: { x: number; z: number }[];
  mesh: { x: number; z: number }[];
}

/** A mesh blocks when it rises above a step and stands on the ground: the line through it reaches down below 70% of its top (a roof overhang or a floating beam does not). */
const BODY_HIGH = 0.45;
const STANDS = 0.7;

const inBox = (b: Box, x: number, z: number, grow: number) => Math.abs(x - b.x) <= b.hx + grow && Math.abs(z - b.z) <= b.hz + grow;
const inCircle = (c: Circle, x: number, z: number, grow: number) => Math.hypot(x - c.x, z - c.z) <= c.r + grow;

/** Meshes under `root` that are visible, skipping `skip` (decor, pickups, flat hazards: not solid by design). */
export function visibleMeshes(root: Object3D, skip: (o: Object3D) => boolean): Mesh[] {
  const out: Mesh[] = [];
  const walk = (o: Object3D) => {
    if (!o.visible || skip(o)) return;
    if ((o as Mesh).isMesh && !(o as { isInstancedMesh?: boolean }).isInstancedMesh) out.push(o as Mesh);
    o.children.forEach(walk);
  };
  walk(root);
  return out;
}

export function auditColliders(meshes: readonly Mesh[], colliders: Colliders, area: AuditArea, cell = 0.25, margin = 0.12): AuditResult {
  const mats: [Material, Side][] = [];
  for (const m of meshes) {
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      mats.push([mat, mat.side]);
      mat.side = DoubleSide;
    }
    m.updateWorldMatrix(true, false);
  }
  const ray = new Raycaster();
  const down = new Vector3(0, -1, 0);
  const result: AuditResult = { cell, invisible: [], walkThrough: [], collider: [], mesh: [] };
  try {
    for (let z = area.z0 + cell / 2; z < area.z1; z += cell) {
      for (let x = area.x0 + cell / 2; x < area.x1; x += cell) {
        const solid = colliders.boxes.some((b) => inBox(b, x, z, 0)) || colliders.circles.some((c) => inCircle(c, x, z, 0));
        // well inside / well outside: the band along an edge is allowed to differ by the sample margin
        const deepIn = colliders.boxes.some((b) => inBox(b, x, z, -margin)) || colliders.circles.some((c) => inCircle(c, x, z, -margin));
        const nearIn = colliders.boxes.some((b) => inBox(b, x, z, margin)) || colliders.circles.some((c) => inCircle(c, x, z, margin));
        ray.set(new Vector3(x, 60, z), down);
        const byMesh = new Map<Object3D, number[]>();
        for (const h of ray.intersectObjects(meshes as Mesh[], false)) {
          const ys = byMesh.get(h.object) ?? [];
          ys.push(h.point.y);
          byMesh.set(h.object, ys);
        }
        let blocks = false;
        for (const ys of byMesh.values()) {
          const top = Math.max(...ys);
          if (top > BODY_HIGH && Math.min(...ys) < top * STANDS) blocks = true;
        }
        if (solid) result.collider.push({ x, z });
        if (blocks) result.mesh.push({ x, z });
        if (deepIn && !blocks) result.invisible.push({ x, z });
        if (!nearIn && blocks) result.walkThrough.push({ x, z });
      }
    }
  } finally {
    for (const [mat, side] of mats) mat.side = side;
  }
  return result;
}

/** Top-down SVG: meshes grey, colliders as red outlines, invisible colliders solid red, walk-through meshes yellow. */
export function auditSvg(result: AuditResult, colliders: Colliders, area: AuditArea, floors: readonly AuditArea[] = [], px = 14): string {
  const w = (area.x1 - area.x0) * px;
  const h = (area.z1 - area.z0) * px;
  const X = (x: number) => ((x - area.x0) * px).toFixed(1);
  const Z = (z: number) => ((z - area.z0) * px).toFixed(1);
  const s = result.cell * px;
  const cells = (pts: { x: number; z: number }[], fill: string) =>
    pts.map((p) => `<rect x="${X(p.x - result.cell / 2)}" y="${Z(p.z - result.cell / 2)}" width="${s.toFixed(1)}" height="${s.toFixed(1)}" fill="${fill}"/>`).join('');
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#14101c"/>`,
    ...floors.map((f) => `<rect x="${X(f.x0)}" y="${Z(f.z0)}" width="${((f.x1 - f.x0) * px).toFixed(1)}" height="${((f.z1 - f.z0) * px).toFixed(1)}" fill="#2c6a4a"/>`),
    cells(result.mesh, '#8a8f99'),
    cells(result.walkThrough, '#ffd23f'),
    cells(result.invisible, '#ff2d2d'),
    ...colliders.boxes.map((b) => `<rect x="${X(b.x - b.hx)}" y="${Z(b.z - b.hz)}" width="${(b.hx * 2 * px).toFixed(1)}" height="${(b.hz * 2 * px).toFixed(1)}" fill="none" stroke="#ff4fa3" stroke-width="1.5"/>`),
    ...colliders.circles.map((c) => `<circle cx="${X(c.x)}" cy="${Z(c.z)}" r="${(c.r * px).toFixed(1)}" fill="none" stroke="#ff4fa3" stroke-width="1.5"/>`),
    `<text x="8" y="16" fill="#fff" font-family="monospace" font-size="13">grey = blocking mesh · pink outline = collider · red = collider with no mesh (${result.invisible.length}) · yellow = mesh with no collider (${result.walkThrough.length})</text></svg>`,
  ];
  return parts.join('');
}
