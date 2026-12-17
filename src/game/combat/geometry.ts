/** Is a circle (center, radius) inside the sector in front of `origin`? Pure XZ math. */
export function inSector(
  origin: { x: number; z: number },
  facing: { x: number; y: number },
  radius: number,
  arcDeg: number,
  target: { x: number; z: number },
  targetRadius: number,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > radius + targetRadius) return false;
  if (arcDeg >= 360 || dist <= targetRadius) return true;
  const cos = (dx * facing.x + dz * facing.y) / dist;
  const half = (arcDeg / 2) * (Math.PI / 180);
  // Widen the cone by the angle the target's body covers, so edge-clipping hits count.
  const slack = Math.asin(Math.min(1, targetRadius / dist));
  return Math.acos(Math.max(-1, Math.min(1, cos))) <= half + slack;
}
