import { Color, type DirectionalLight, type AmbientLight, BoxGeometry, Fog, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, type Scene } from 'three';
import { doorPlug, wallSegments } from './geometry';
import type { BiomeDef, RoomDef } from './schema';

const mat = (color: string, emissive?: string, k = 0) =>
  new MeshStandardMaterial({ color, ...(emissive ? { emissive, emissiveIntensity: k } : {}) });

/** Tint the shared scene: background, fog, ambient and sun come from the biome, the room templates stay the same. */
export function applyBiome(scene: Scene, biome: BiomeDef, ambient: AmbientLight, sun: DirectionalLight): void {
  scene.background = new Color(biome.background);
  scene.fog = new Fog(biome.fog.color, biome.fog.near, biome.fog.far);
  ambient.color.set(biome.ambient.color);
  ambient.intensity = biome.ambient.intensity;
  sun.color.set(biome.sun.color);
  sun.intensity = biome.sun.intensity;
  sun.position.set(...biome.sun.position);
}

/** The block-out meshes of one room: floor, walls with door gaps, obstacles, door plugs, crystal nodes. */
export class RoomView {
  readonly group = new Group();
  private plugs = new Map<string, { mesh: Mesh; height: number }>();
  private locked: MeshStandardMaterial;
  private open: MeshStandardMaterial;

  constructor(private room: RoomDef, biome: BiomeDef) {
    const { halfX, halfZ } = room.bounds;
    const floor = new Mesh(new PlaneGeometry(halfX * 2, halfZ * 2), mat(biome.floor));
    floor.rotation.x = -Math.PI / 2;
    this.group.add(floor);

    const wallMat = mat(biome.wall);
    for (const w of wallSegments(room)) this.group.add(block(wallMat, w.box.hx * 2, w.height, w.box.hz * 2, w.box.x, w.box.z));
    const obstacleMat = mat(biome.obstacle);
    for (const o of room.obstacles) this.group.add(block(obstacleMat, o.w, o.h, o.d, o.x, o.z));

    this.locked = mat(biome.door.locked, biome.door.locked, 0.35);
    this.open = mat(biome.door.open, biome.door.open, 0.5);
    for (const d of room.doors) {
      const p = doorPlug(room, d);
      const height = room.wallHeight * 0.7;
      const mesh = block(this.locked, p.hx * 2, height, p.hz * 2, p.x, p.z);
      this.group.add(mesh);
      this.plugs.set(d.id, { mesh, height });
    }

    const nodeMat = mat(biome.node, biome.node, 0.8);
    const rareMat = mat(biome.rareNode, biome.rareNode, 0.9);
    for (const n of room.nodes) {
      const r = n.rare ? 0.85 : 0.6;
      const crystal = new Mesh(new OctahedronGeometry(r), n.rare ? rareMat : nodeMat);
      crystal.scale.y = 1.5;
      crystal.position.set(n.x, r * 1.5, n.z);
      this.group.add(crystal);
    }
  }

  /** Locked: a solid red slab in the doorway. Open: it sinks to a green threshold. */
  setLocked(locked: boolean): void {
    for (const { mesh, height } of this.plugs.values()) {
      mesh.material = locked ? this.locked : this.open;
      mesh.scale.y = locked ? 1 : 0.04;
      mesh.position.y = locked ? height / 2 : 0.02;
    }
  }

  dispose(): void {
    const mats = new Set<MeshStandardMaterial>();
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        mats.add(o.material as MeshStandardMaterial);
      }
    });
    mats.forEach((m) => m.dispose());
    this.group.removeFromParent();
  }
}

function block(m: MeshStandardMaterial, w: number, h: number, d: number, x: number, z: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), m);
  mesh.position.set(x, h / 2, z);
  return mesh;
}
