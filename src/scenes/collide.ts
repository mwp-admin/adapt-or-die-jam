export interface Box {
  x: number;
  z: number;
  /** Half extents. */
  hx: number;
  hz: number;
}

export interface Circle {
  x: number;
  z: number;
  r: number;
}

/** Push a circle (the player) out of a box. Returns the corrected position. */
export function pushOutOfBox(p: Circle, b: Box): { x: number; z: number } {
  const cx = Math.max(b.x - b.hx, Math.min(p.x, b.x + b.hx));
  const cz = Math.max(b.z - b.hz, Math.min(p.z, b.z + b.hz));
  let dx = p.x - cx;
  let dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= p.r * p.r) return { x: p.x, z: p.z };
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    const k = (p.r - d) / d;
    return { x: p.x + dx * k, z: p.z + dz * k };
  }
  // Centre is inside the box: leave through the nearest face.
  dx = p.x - b.x;
  dz = p.z - b.z;
  const ox = b.hx - Math.abs(dx);
  const oz = b.hz - Math.abs(dz);
  return ox < oz
    ? { x: b.x + Math.sign(dx || 1) * (b.hx + p.r), z: p.z }
    : { x: p.x, z: b.z + Math.sign(dz || 1) * (b.hz + p.r) };
}

/** Push a circle out of a round obstacle. */
export function pushOutOfCircle(p: Circle, o: Circle): { x: number; z: number } {
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  const min = p.r + o.r;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min) return { x: p.x, z: p.z };
  const d = Math.sqrt(d2);
  if (d < 1e-9) return { x: o.x + min, z: p.z };
  return { x: o.x + (dx / d) * min, z: o.z + (dz / d) * min };
}

export function clampToBounds(p: Circle, halfX: number, halfZ: number): { x: number; z: number } {
  return {
    x: Math.max(-halfX + p.r, Math.min(halfX - p.r, p.x)),
    z: Math.max(-halfZ + p.r, Math.min(halfZ - p.r, p.z)),
  };
}
