// Debug view of what the player really collides with: outlines of every solid, seen from any angle (`?dev`, F2 toggles).
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments } from 'three';
import type { Box, Circle } from '../scenes/collide';

export interface ColliderShapes {
  /** solid boxes (centre + half extents), what the mover/rigidbody pushes the player out of */
  boxes: readonly Box[];
  circles?: readonly Circle[];
  /** walkable floor rectangles, drawn green, so a solid outside them (or a floor with no way in) stands out */
  floors?: readonly Box[];
}

const Y = 0.12;
const SEGMENTS = 24;

/** Pure: the XZ segments (x1, z1, x2, z2 ...) of the outlines. Exported for tests. */
export function outlineSegments(boxes: readonly Box[], circles: readonly Circle[] = []): number[] {
  const out: number[] = [];
  for (const b of boxes) {
    const x0 = b.x - b.hx, x1 = b.x + b.hx, z0 = b.z - b.hz, z1 = b.z + b.hz;
    out.push(x0, z0, x1, z0, x1, z0, x1, z1, x1, z1, x0, z1, x0, z1, x0, z0);
  }
  for (const c of circles) {
    for (let i = 0; i < SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      const b = ((i + 1) / SEGMENTS) * Math.PI * 2;
      out.push(c.x + Math.cos(a) * c.r, c.z + Math.sin(a) * c.r, c.x + Math.cos(b) * c.r, c.z + Math.sin(b) * c.r);
    }
  }
  return out;
}

function lines(xz: number[], color: string, y: number): LineSegments {
  const pos: number[] = [];
  for (let i = 0; i < xz.length; i += 2) pos.push(xz[i]!, y, xz[i + 1]!);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const mat = new LineBasicMaterial({ color, depthTest: false, transparent: true });
  const l = new LineSegments(geo, mat);
  l.renderOrder = 999;
  l.frustumCulled = false;
  return l;
}

/** `?dev` in the URL, or `?colliders`. */
export const colliderViewWanted = (search: string): boolean => /[?&](dev|colliders)\b/.test(search);

/** Outlines in the scene: magenta = solid, green = floor. Rebuilds only when the shapes change. */
export class ColliderOverlay {
  readonly group = new Group();
  private sig = '';
  private _on: boolean;

  constructor(on = colliderViewWanted(typeof location === 'undefined' ? '' : location.search)) {
    this._on = on;
    this.group.visible = on;
    this.group.name = 'colliders';
  }

  get on(): boolean {
    return this._on;
  }
  set on(v: boolean) {
    this._on = v;
    this.group.visible = v;
  }

  update(s: ColliderShapes | null): void {
    if (!this._on || !s) return;
    const sig = signature(s);
    if (sig === this.sig) return;
    this.sig = sig;
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      (c as LineSegments).geometry.dispose();
      ((c as LineSegments).material as LineBasicMaterial).dispose();
    }
    if (s.floors?.length) this.group.add(lines(outlineSegments(s.floors), '#33ff66', Y - 0.04));
    this.group.add(lines(outlineSegments(s.boxes, s.circles), '#ff2bd6', Y));
  }
}

function signature(s: ColliderShapes): string {
  let h = s.boxes.length * 31 + (s.circles?.length ?? 0) * 17 + (s.floors?.length ?? 0);
  for (const b of s.boxes) h = (h * 1.000003 + b.x * 7 + b.z * 13 + b.hx * 3 + b.hz * 5) % 1e9;
  for (const c of s.circles ?? []) h = (h * 1.000003 + c.x * 7 + c.z * 13 + c.r) % 1e9;
  return `${s.boxes.length}:${s.circles?.length ?? 0}:${h.toFixed(4)}`;
}
