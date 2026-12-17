// A bobbing arrow floating over the quest target in the town. Pure Three; the scene adds `group` and calls `update`.
import { ConeGeometry, Group, Mesh, MeshStandardMaterial } from 'three';

export class QuestArrow {
  readonly group = new Group();
  private t = 0;
  private baseY = 9;

  constructor(color = '#35e0ff') {
    const cone = new Mesh(new ConeGeometry(0.9, 1.8, 4), new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
    cone.rotation.x = Math.PI; // point down
    this.group.add(cone);
    this.group.visible = false;
  }

  /** Point at a spot (x, z) with an arrow `height` above the ground, or hide it with null. */
  setTarget(spot: { x: number; z: number } | null, height = 9): void {
    this.group.visible = !!spot;
    if (!spot) return;
    this.baseY = height;
    this.group.position.set(spot.x, height, spot.z);
  }

  update(dt: number): void {
    this.t += dt;
    if (this.group.visible) this.group.position.y = this.baseY + Math.sin(this.t * 3) * 0.5;
    this.group.rotation.y += dt * 1.5;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as MeshStandardMaterial).dispose();
      }
    });
  }
}
