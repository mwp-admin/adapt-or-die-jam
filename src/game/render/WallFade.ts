import { type Material, type Mesh } from 'three';

export interface FadeTuning {
  /** XZ distance from the player to a camera-side wall at which it starts to fade. */
  distance: number;
  /** Opacity of a fully faded wall. */
  opacity: number;
  /** 1/s, exponential. */
  sharpness: number;
}

export interface FadeBox {
  pos: readonly [number, number, number];
  size: readonly [number, number, number];
}

/**
 * Target opacity of a wall: faded only when it stands on the camera's side of
 * the player (so it can cover them) and the player is close to it.
 * `camDir` is the unit XZ direction from the player toward the camera.
 */
export function wallOpacity(box: FadeBox, player: { x: number; z: number }, camDir: { x: number; z: number }, t: FadeTuning): number {
  const dx = Math.max(Math.abs(player.x - box.pos[0]) - box.size[0] / 2, 0);
  const dz = Math.max(Math.abs(player.z - box.pos[2]) - box.size[2] / 2, 0);
  const cameraSide = (box.pos[0] - player.x) * camDir.x + (box.pos[2] - player.z) * camDir.z > 0;
  return cameraSide && Math.hypot(dx, dz) < t.distance ? t.opacity : 1;
}

/** Eases a wall mesh's material toward its target opacity. */
export function fadeWall(mesh: Mesh, target: number, dt: number, sharpness: number): void {
  const m = mesh.material as Material;
  m.opacity += (target - m.opacity) * (1 - Math.exp(-sharpness * dt));
  m.transparent = m.opacity < 0.995;
  m.depthWrite = !m.transparent;
}
