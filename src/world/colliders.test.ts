// The rule: every collider has a visible mesh of the same footprint, and anything with no mesh is walkable.
// Casts rays through the real level / room / town meshes and compares them with the real colliders.
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import layout from '../scenes/town.layout.json';
import { TreeVisual, buildGround, buildNpc, buildRubble } from './townBuilder';
import { BuildingVisual } from './buildingVisual';
import { buildTownModel } from './townModel';
import { auditColliders, auditSvg, visibleMeshes, type AuditArea } from './colliderAudit';
import { worldFiles } from './rooms/dataFiles';
import { loadWorld } from './rooms/loader';
import { RoomRuntime } from './rooms/RoomRuntime';
import { RoomView } from './rooms/RoomView';
import { generateLevel, LevelRuntime, LevelView, type LevelSpec } from './level';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, type Object3D } from 'three';

const W = loadWorld(worldFiles).world!;
const SPEC: LevelSpec = { chambers: [3, 5], branches: [1, 2] };
const SHOTS = process.env.COLLIDER_SHOTS; // a directory: also write the top-down SVGs there

/** Scenery groups (decor, hazards) and crystal pickups are walkable by design; only the walls, obstacles, chests and gates count. */
const notSolid = (o: Object3D) => (o.type === 'Group' && o.parent !== null) || (o as { geometry?: { type: string } }).geometry?.type === 'OctahedronGeometry';
const report = (r: ReturnType<typeof auditColliders>) => ({ invisible: r.invisible.length, walkThrough: r.walkThrough.length, where: [...r.invisible.slice(0, 4), ...r.walkThrough.slice(0, 4)] });

function save(name: string, svg: string): void {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(`${SHOTS}/${name}.svg`, svg);
}

describe('colliders match meshes: generated levels', () => {
  const cases = [['lungs', 11], ['lungs', 4242], ['gut', 7], ['marrow', 3]] as const;
  for (const [biomeId, seed] of cases) {
    it(`${biomeId} seed ${seed}, gate open and sealed`, () => {
      const level = generateLevel(W, biomeId, SPEC, ['acid_pool', 'bone_spike', 'pillar_lanes', 'alveoli_pillar'], seed);
      for (const sealed of [false, true]) {
        const rt = new LevelRuntime(level);
        const view = new LevelView(level, W.biomes.get(level.biome)!);
        if (sealed) rt.seal();
        view.setSealed(sealed);
        const meshes = visibleMeshes(view.group, notSolid);
        const colliders = { boxes: rt.colliders(), circles: [] };
        const area: AuditArea = { x0: level.bounds.x0 - 1, x1: level.bounds.x1 + 1, z0: level.bounds.z0 - 1, z1: level.bounds.z1 + 1 };
        const r = auditColliders(meshes, colliders, area, 0.5, 0.2);
        save(`level_${biomeId}_${seed}${sealed ? '_sealed' : ''}`, auditSvg(r, colliders, area, level.floors));
        expect(report(r), `${biomeId} ${seed} sealed=${sealed}`).toEqual({ invisible: 0, walkThrough: 0, where: [] });
      }
    });
  }
});

describe('colliders match meshes: rooms', () => {
  it('every room, doors locked and open', () => {
    for (const room of W.rooms.values()) {
      const biome = W.biomes.get('lungs') ?? [...W.biomes.values()][0]!;
      for (const locked of [true, false]) {
        const rt = new RoomRuntime(room);
        const view = new RoomView(room, biome);
        if (!locked) rt.clear();
        view.setLocked(locked);
        const meshes = visibleMeshes(view.group, notSolid);
        const colliders = { boxes: rt.colliders(), circles: [] };
        const { halfX, halfZ } = room.bounds;
        const area: AuditArea = { x0: -halfX - 2, x1: halfX + 2, z0: -halfZ - 2, z1: halfZ + 2 };
        const r = auditColliders(meshes, colliders, area, 0.5, 0.2);
        save(`room_${room.id}${locked ? '' : '_open'}`, auditSvg(r, colliders, area, [{ x0: -halfX, x1: halfX, z0: -halfZ, z1: halfZ }]));
        expect(report(r), `${room.id} locked=${locked}`).toEqual({ invisible: 0, walkThrough: 0, where: [] });
      }
    }
  });
});

describe('the audit itself', () => {
  it('flags a collider with no mesh (the invisible wall) and a mesh with no collider', () => {
    const g = new Group();
    const crate = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial());
    crate.position.set(10, 1, 0);
    g.add(crate);
    const area: AuditArea = { x0: -6, x1: 14, z0: -4, z1: 4 };
    const r = auditColliders(visibleMeshes(g, () => false), { boxes: [{ x: 0, z: 0, hx: 1, hz: 1 }], circles: [] }, area);
    expect(r.invisible.length).toBeGreaterThan(0);
    expect(r.walkThrough.length).toBeGreaterThan(0);
    const ok = auditColliders(visibleMeshes(g, () => false), { boxes: [{ x: 10, z: 0, hx: 1, hz: 1 }], circles: [] }, area);
    expect([ok.invisible.length, ok.walkThrough.length]).toEqual([0, 0]);
  });
});

describe('colliders match meshes: town', () => {
  for (const lv of [0, 1, 2, 3]) {
    it(`every building at L${lv}`, () => {
      const g = new Group();
      g.add(buildRubble(), buildNpc(), new TreeVisual().group);
      for (const b of layout.buildings) {
        const v = new BuildingVisual(b);
        v.setLevel(lv);
        g.add(v.group);
      }
      const model = buildTownModel(layout, () => lv);
      const area: AuditArea = { x0: -layout.ground.halfX, x1: layout.ground.halfX, z0: -layout.ground.halfZ, z1: layout.ground.halfZ };
      const r = auditColliders(visibleMeshes(g, () => false), model, area, 0.25, 0.2);
      save(`town_L${lv}`, auditSvg(r, model, area, [{ x0: area.x0, x1: area.x1, z0: area.z0, z1: area.z1 }]));
      expect(report(r), `town L${lv}`).toEqual({ invisible: 0, walkThrough: 0, where: [] });
    });
  }
  void buildGround;
});
