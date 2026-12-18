import { Color, type DirectionalLight, type HemisphereLight, type Light, BoxGeometry, ConeGeometry, Fog, Group, InstancedMesh, Mesh, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, type Scene } from 'three';
import type { LiquidLookDef } from '../../core/content/schema';
import { LiquidPool } from '../../game/render/Liquid';
import { buildRim, buildTrees, foldsMaterial, rimChunks } from './brainLook';
import { buildDecor } from './decor';
import { doorPlug, wallSegments } from './geometry';
import type { BiomeDef, HazardDef, RoomDef } from './schema';

const mat = (color: string, emissive?: string, k = 0) =>
  new MeshStandardMaterial({ color, ...(emissive ? { emissive, emissiveIntensity: k } : {}) });

/** Tint the shared scene: background, fog, ambient and sun come from the biome, the room templates stay the same. */
export function applyBiome(scene: Scene, biome: BiomeDef, ambient: Light, sun: DirectionalLight): void {
  scene.background = new Color(biome.background);
  scene.fog = new Fog(biome.fog.color, biome.fog.near, biome.fog.far);
  ambient.color.set(biome.ambient.color);
  ambient.intensity = biome.ambient.intensity;
  sun.color.set(biome.sun.color);
  sun.intensity = biome.sun.intensity;
  sun.position.set(...biome.sun.position);
}

/** The lights a biome's `lighting` block can tint besides ambient and sun. */
export interface RigLights {
  ambient: HemisphereLight;
  rim: DirectionalLight;
  back: DirectionalLight;
}

/** What the rig looked like before any biome touched it, so a biome without `lighting` puts it back. */
export interface RigBase {
  ground: Color;
  rim: { color: Color; intensity: number };
  back: { color: Color; intensity: number };
}

export function rigBase(l: RigLights): RigBase {
  return {
    ground: l.ambient.groundColor.clone(),
    rim: { color: l.rim.color.clone(), intensity: l.rim.intensity },
    back: { color: l.back.color.clone(), intensity: l.back.intensity },
  };
}

/** Apply (or undo, when the biome has none) the biome's extra lighting: hemisphere ground, rim and back lights. */
export function applyLighting(biome: BiomeDef, l: RigLights, base: RigBase): void {
  const b = biome.lighting;
  l.ambient.groundColor.set(b?.hemiGround ?? base.ground);
  for (const k of ['rim', 'back'] as const) {
    const o = b?.[k];
    l[k].color.set(o?.color ?? base[k].color);
    l[k].intensity = o?.intensity ?? base[k].intensity;
  }
}

/** The block-out meshes of one room: floor, walls with door gaps, obstacles, door plugs, crystal nodes. */
export class RoomView {
  readonly group = new Group();
  private chestMeshes: Mesh[] = [];
  private plugs = new Map<string, { mesh: Mesh; height: number }>();
  private locked: MeshStandardMaterial;
  private open: MeshStandardMaterial;
  /** liquid hazards (acid), whose wobble runs on `update` */
  readonly pools: LiquidPool[] = [];

  constructor(private room: RoomDef, biome: BiomeDef, liquid?: LiquidLookDef) {
    const { halfX, halfZ } = room.bounds;
    const floor = new Mesh(new PlaneGeometry(halfX * 2, halfZ * 2), biome.floorFolds ? foldsMaterial(biome.floorFolds, halfX, halfZ) : mat(biome.floor));
    floor.rotation.x = -Math.PI / 2;
    this.group.add(floor);

    const wallMat = mat(biome.wall);
    const rim = biome.rimBlocks;
    for (const w of wallSegments(room)) {
      if (!rim) this.group.add(block(wallMat, w.box.hx * 2, w.height, w.box.hz * 2, w.box.x, w.box.z));
      else this.group.add(buildRim(rimChunks([w.box], rim), w.height, rim));
    }
    if (biome.trees.length) this.group.add(buildTrees(biome.trees, room.bounds));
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

    this.group.add(buildDecor(room, biome));
    for (const h of room.hazards) this.group.add(hazardMesh(h, biome, liquid ? { look: liquid, pools: this.pools } : undefined));
    const chestMat = mat(biome.chest, biome.chest, 0.25);
    for (const c of room.chests) {
      const mesh = block(chestMat, c.size, c.size * 0.8, c.size, c.x, c.z);
      this.chestMeshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Run the liquids' wobble; `time` is the scene clock. */
  update(time: number): void {
    for (const p of this.pools) p.still(time);
  }

  /** The chest at `index` was broken: take it off the floor. */
  breakChest(index: number): void {
    const m = this.chestMeshes[index];
    if (m) m.visible = false;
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
        if (o instanceof InstancedMesh) o.dispose();
      }
    });
    mats.forEach((m) => m.dispose());
    this.group.removeFromParent();
  }
}

/** `liquid`: draw acid as real liquid (the pool is added to `pools` so the view can run it); without it, a flat glowing slab. */
export function hazardMesh(h: HazardDef, biome: BiomeDef, liquid?: { look: LiquidLookDef; pools: LiquidPool[] }): Mesh | Group {
  if (h.kind === 'acid') return liquid ? acidLiquid(h, biome.hazard.acid, liquid.look, liquid.pools) : acidPool(h, biome.hazard.acid);
  if (h.kind === 'spikes') return spikePatch(h, biome.hazard.spikes);
  if (h.kind === 'gust') return gustZone(h, biome.hazard.gust);
  return mucusFloor(h, biome.hazard.mucus);
}

/** Pale slab with a row of chevrons pointing where it pushes: readable from the fixed camera. */
function gustZone(h: HazardDef, color: string): Group {
  const g = new Group();
  const slab = new Mesh(new BoxGeometry(h.w, 0.04, h.d), new MeshStandardMaterial({ color, transparent: true, opacity: 0.45 }));
  slab.position.set(h.x, 0.03, h.z);
  g.add(slab);
  const dir = h.push ?? { x: 0, z: -1 };
  const yaw = Math.atan2(dir.x, dir.z);
  const arrowMat = mat(color, color, 0.6);
  const geo = new ConeGeometry(0.35, 0.9, 3);
  const cols = Math.max(1, Math.round(h.w / 2.5));
  const rows = Math.max(1, Math.round(h.d / 2.5));
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = new Mesh(geo, arrowMat);
      a.rotation.set(Math.PI / 2, 0, 0); // cone tip along +Z
      a.rotation.order = 'YXZ';
      a.rotation.y = yaw;
      a.position.set(h.x - h.w / 2 + ((i + 0.5) * h.w) / cols, 0.1, h.z - h.d / 2 + ((j + 0.5) * h.d) / rows);
      g.add(a);
    }
  }
  return g;
}

/** Glossy slab, slightly raised so the edge reads. */
function mucusFloor(h: HazardDef, color: string): Mesh {
  const m = new Mesh(new BoxGeometry(h.w, 0.1, h.d), new MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.2 }));
  m.position.set(h.x, 0.05, h.z);
  return m;
}

/** Acid as a liquid filling the hazard's rectangle: wobbling edge, wet highlights, bubbles. */
function acidLiquid(h: HazardDef, color: string, look: LiquidLookDef, pools: LiquidPool[]): Mesh {
  const pool = new LiquidPool(look, color, 1, (h.x * 12.9898 + h.z * 78.233) % 100, 0.92);
  pool.mesh.scale.set(h.w / 2, h.d / 2, 1);
  pool.mesh.position.set(h.x, 0.06, h.z);
  pool.still(0);
  pools.push(pool);
  return pool.mesh;
}

/** Flat glowing slab just above the floor. */
function acidPool(h: HazardDef, color: string): Mesh {
  const m = new Mesh(new BoxGeometry(h.w, 0.12, h.d), mat(color, color, 0.5));
  m.position.set(h.x, 0.06, h.z);
  return m;
}

/** A dark base with a grid of small cones: reads as spikes from the fixed camera. */
function spikePatch(h: HazardDef, color: string): Group {
  const g = new Group();
  const base = new Mesh(new BoxGeometry(h.w, 0.1, h.d), mat(color));
  base.position.set(h.x, 0.05, h.z);
  g.add(base);
  const spikeMat = mat(color, color, 0.3);
  const geo = new ConeGeometry(0.22, 0.7, 5);
  const cols = Math.max(1, Math.round(h.w / 0.9));
  const rows = Math.max(1, Math.round(h.d / 0.9));
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const s = new Mesh(geo, spikeMat);
      s.position.set(h.x - h.w / 2 + ((i + 0.5) * h.w) / cols, 0.45, h.z - h.d / 2 + ((j + 0.5) * h.d) / rows);
      g.add(s);
    }
  }
  return g;
}

function block(m: MeshStandardMaterial, w: number, h: number, d: number, x: number, z: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), m);
  mesh.position.set(x, h / 2, z);
  return mesh;
}
