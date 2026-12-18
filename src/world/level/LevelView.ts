// Block-out meshes of a generated level. Static geometry is merged per material (floor, walls, obstacles: 3 draw calls),
// scenery is instanced; only the crates, the gate, the exit pad and the crystals are separate meshes.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LiquidLookDef } from '../../core/content/schema';
import type { LiquidPool } from '../../game/render/Liquid';
import { buildDecor } from '../rooms/decor';
import { hazardMesh } from '../rooms/RoomView';
import type { BiomeDef, DoorDef, RoomDef } from '../rooms/schema';
import type { Chamber, LevelDef } from './generate';
import { inRect } from './walls';

const mat = (color: string, emissive?: string, k = 0) => new MeshStandardMaterial({ color, ...(emissive ? { emissive, emissiveIntensity: k } : {}) });

function slab(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y, z);
}

function merged(parts: BufferGeometry[], material: MeshStandardMaterial): Mesh | null {
  if (!parts.length) return null;
  const geo = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return geo ? new Mesh(geo, material) : null;
}

/** A chamber as a RoomDef in its own local coordinates (what the scenery placer wants): doors where the corridors join. */
function localRoom(level: LevelDef, c: Chamber): RoomDef {
  const doors: DoorDef[] = [];
  for (const k of level.corridors) {
    if (k.from !== c.id && k.to !== c.id) continue;
    const r = k.rect;
    const side = r.x0 >= c.cx + c.halfX - 1e-6 ? 'east' : r.x1 <= c.cx - c.halfX + 1e-6 ? 'west' : r.z1 <= c.cz - c.halfZ + 1e-6 ? 'north' : 'south';
    doors.push({ id: `${side}_${doors.length}`, side, offset: 0, width: 4, role: doors.length === 0 ? 'entry' : 'exit' });
  }
  const here = { x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ };
  const mine = <T extends { x: number; z: number }>(a: T[]) => a.filter((o) => inRect(here, o.x, o.z));
  const local = <T extends { x: number; z: number }>(o: T): T => ({ ...o, x: o.x - c.cx, z: o.z - c.cz });
  return {
    id: `${level.seed}_${c.id}`,
    kind: c.kind === 'boss' ? 'boss' : 'combat',
    bounds: { halfX: c.halfX, halfZ: c.halfZ },
    wallHeight: 3.2,
    frontWallHeight: 0.9,
    wallThickness: level.wallThickness,
    obstacles: mine(level.obstacles).map(local),
    doors,
    spawns: { player: { x: 0, z: 0 }, enemies: mine(level.slots).map(local) },
    nodes: mine(level.nodes).map(local),
    hazards: mine(level.hazards).map(local),
    chests: mine(level.chests).map(local),
  } as RoomDef;
}

export class LevelView {
  readonly group = new Group();
  private chestMeshes: Mesh[] = [];
  private gate: Mesh;
  private pad: Mesh;
  private padOpen: MeshStandardMaterial;
  private padShut: MeshStandardMaterial;
  private gateShut: MeshStandardMaterial;

  /** liquid hazards (acid), whose wobble runs on `update` */
  readonly pools: LiquidPool[] = [];

  constructor(readonly level: LevelDef, biome: BiomeDef, liquid?: LiquidLookDef) {
    const g = this.group;
    const add = (m: Mesh | null) => m && g.add(m);

    add(merged(level.floors.map((f) => slab(f.x1 - f.x0, 0.2, f.z1 - f.z0, (f.x0 + f.x1) / 2, -0.1, (f.z0 + f.z1) / 2)), mat(biome.floor)));
    add(merged(level.walls.map((w) => slab(w.box.hx * 2, w.height, w.box.hz * 2, w.box.x, w.height / 2, w.box.z)), mat(biome.wall)));
    add(merged(level.obstacles.map((o) => slab(o.w, o.h, o.d, o.x, o.h / 2, o.z)), mat(biome.obstacle)));

    const nodeMat = mat(biome.node, biome.node, 0.8);
    const rareMat = mat(biome.rareNode, biome.rareNode, 0.9);
    for (const n of level.nodes) {
      const r = n.rare ? 0.85 : 0.6;
      const crystal = new Mesh(new OctahedronGeometry(r), n.rare ? rareMat : nodeMat);
      crystal.scale.y = 1.5;
      crystal.position.set(n.x, r * 1.5, n.z);
      g.add(crystal);
    }

    for (const c of level.chambers) {
      const decor = buildDecor(localRoom(level, c), biome);
      decor.position.set(c.cx, 0, c.cz);
      g.add(decor);
    }
    for (const h of level.hazards) g.add(hazardMesh(h, biome, liquid ? { look: liquid, pools: this.pools } : undefined));
    const chestMat = mat(biome.chest, biome.chest, 0.25);
    for (const c of level.chests) {
      const mesh = new Mesh(new BoxGeometry(c.size, c.size * 0.8, c.size), chestMat);
      mesh.position.set(c.x, (c.size * 0.8) / 2, c.z);
      this.chestMeshes.push(mesh);
      g.add(mesh);
    }

    // the boss gate: not drawn while open, a red slab once sealed
    this.gateShut = mat(biome.door.locked, biome.door.locked, 0.35);
    const gh = (level.walls[0]?.height ?? 3.2) * 0.7;
    this.gate = new Mesh(new BoxGeometry(level.gate.hx * 2, gh, level.gate.hz * 2), this.gateShut);
    this.gate.position.set(level.gate.x, gh / 2, level.gate.z);
    this.gate.visible = false;
    g.add(this.gate);

    // the exit pad: dim until the boss is dead, then glowing
    this.padShut = mat(biome.door.locked, biome.door.locked, 0.15);
    this.padOpen = mat(biome.door.open, biome.door.open, 0.9);
    const p = level.exitPad;
    this.pad = new Mesh(new BoxGeometry(p.hx * 2, 0.12, p.hz * 2), this.padShut);
    this.pad.position.set(p.x, 0.06, p.z);
    g.add(this.pad);
  }

  breakChest(index: number): void {
    const m = this.chestMeshes[index];
    if (m) m.visible = false;
  }

  /** Sealed: the gate slab appears. Open: gone. */
  setSealed(sealed: boolean): void {
    this.gate.visible = sealed;
  }

  /** Cleared: the exit pad glows. */
  setCleared(cleared: boolean): void {
    this.pad.material = cleared ? this.padOpen : this.padShut;
    this.pad.position.y = cleared ? 0.1 : 0.06;
  }

  /** Run the liquids' wobble; `time` is the scene clock. */
  update(time: number): void {
    for (const p of this.pools) p.still(time);
  }

  dispose(): void {
    const mats = new Set<MeshStandardMaterial>();
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        mats.add(o.material as MeshStandardMaterial);
      }
    });
    [this.padOpen, this.padShut, this.gateShut].forEach((m) => mats.add(m));
    mats.forEach((m) => m.dispose());
    this.group.removeFromParent();
  }
}
