import { Vector3 } from 'three';

/** Static axis-aligned box. min/max are world-space corners. */
export interface AABB {
  min: Vector3;
  max: Vector3;
}

export function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): AABB {
  return {
    min: new Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
    max: new Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2),
  };
}

/** Static level geometry the kinematic sim collides against. */
export class PhysicsWorld {
  boxes: AABB[] = [];
  /** Infinite floor at this height; null = no floor. */
  groundY: number | null = 0;

  add(b: AABB): AABB {
    this.boxes.push(b);
    return b;
  }

  /** Height of the highest surface under (x, z) at or below p.y: for blob shadows. */
  surfaceBelow(p: Vector3): number {
    let top = this.groundY ?? -Infinity;
    for (const b of this.boxes) {
      if (p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z && b.max.y <= p.y + 1e-3) {
        top = Math.max(top, b.max.y);
      }
    }
    return top;
  }
}
