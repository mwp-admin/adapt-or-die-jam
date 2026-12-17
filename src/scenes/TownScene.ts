import { BoxGeometry, CircleGeometry, CylinderGeometry, DodecahedronGeometry, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { BlockoutScene, type CameraRig, PLAYER_HEIGHT, capsule } from './BlockoutScene';
import type { Box, Circle } from './collide';
import { type Interactable, nearestInteractable } from './interactables';
import layout from './town.layout.json';

/** Fixed, pulled-back camera framing the whole town (pix: pull back ~25% from the first cut so it all fits). */
const CAMERA: CameraRig = { x: 0, y: 37, z: 32, lookAt: { x: 0, y: 0, z: 1 }, fov: 38 };
/** Town building level until rex's save/economy lands: everything starts ruined. */
const RUINED = 0;

const mat = (color: string) => new MeshStandardMaterial({ color });

/** Block-out hub built from town.layout.json (pix): ground + plaza, Tree, ruined buildings, rubble, NPC. */
export class TownScene extends BlockoutScene {
  readonly id = 'town' as const;
  label = 'Town';
  private boxes: Box[] = [];
  private circles: Circle[] = [];
  private interactables: Interactable[] = [];

  protected background = () => layout.ground.void;
  protected rig = () => CAMERA;

  protected build(): void {
    const t = this.three;
    this.boxes = [];
    this.circles = [{ x: layout.tree.x, z: layout.tree.z, r: layout.tree.radius }];
    this.interactables = [];

    const ground = new Mesh(new PlaneGeometry(layout.ground.halfX * 2, layout.ground.halfZ * 2), mat(layout.ground.color));
    ground.rotation.x = -Math.PI / 2;
    t.add(ground);

    const plaza = new Mesh(new CircleGeometry(layout.plaza.radius, 40), mat(layout.plaza.color));
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(layout.plaza.x, 0.02, layout.plaza.z);
    t.add(plaza);

    const tree = new Mesh(new CylinderGeometry(layout.tree.radius, layout.tree.radius, layout.tree.height, 20), mat(layout.tree.color));
    tree.position.set(layout.tree.x, layout.tree.height / 2, layout.tree.z);
    t.add(tree);
    this.interactables.push({
      id: 'tree',
      label: 'open the Tree (body map)',
      x: layout.tree.x,
      z: layout.tree.z,
      radius: layout.tree.interactRadius,
      onInteract: () => this.ctx.go('map'),
    });

    const heightMul = layout.levels.heightMul[RUINED] ?? 1;
    for (const b of layout.buildings) {
      const h = b.h * heightMul;
      const m = new Mesh(new BoxGeometry(b.w, h, b.d), mat(layout.levels.ruinedColor));
      m.position.set(b.x, h / 2, b.z);
      m.name = b.id;
      t.add(m);
      // Collide at full footprint: same at every level, so collision never changes.
      this.boxes.push({ x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2 });
      this.interactables.push({
        id: b.id,
        label: `${b.name} (ruined)`,
        x: b.door.x,
        z: b.door.z,
        radius: b.interactRadius,
        onInteract: () => {},
      });
    }

    for (const r of layout.rubble) {
      if (r.kind === 'wall') {
        const m = new Mesh(new BoxGeometry(r.w, r.h, r.d), mat(layout.levels.ruinedColor));
        m.position.set(r.x, (r.h ?? 1) / 2, r.z);
        m.rotation.y = r.rotY ?? 0;
        t.add(m);
        this.boxes.push({ x: r.x, z: r.z, hx: (r.w ?? 1) / 2, hz: (r.d ?? 1) / 2 });
      } else {
        const rock = new Mesh(new DodecahedronGeometry(r.r), mat('#7d786e'));
        rock.position.set(r.x, (r.r ?? 1) * 0.7, r.z);
        t.add(rock);
        this.circles.push({ x: r.x, z: r.z, r: (r.r ?? 1) * 0.9 });
      }
    }

    const npc = capsule(layout.npc.color);
    npc.position.set(layout.npc.x, PLAYER_HEIGHT / 2, layout.npc.z);
    t.add(npc);
    this.interactables.push({
      id: 'npc',
      label: 'talk',
      x: layout.npc.x,
      z: layout.npc.z,
      radius: layout.npc.interactRadius,
      onInteract: () => {},
    });

    this.mover.reset(layout.playerStart.x, layout.playerStart.z);
  }

  override exit(): void {
    this.ctx.prompt.show(null);
    super.exit();
  }

  update(dt: number): void {
    const input = this.ctx.input;
    this.mover.step(dt, input.moveAxis(), {
      boxes: this.boxes,
      circles: this.circles,
      halfX: layout.bounds.halfX,
      halfZ: layout.bounds.halfZ,
    });

    const near = nearestInteractable(this.interactables, this.mover.x, this.mover.z);
    this.ctx.prompt.show(near ? `E: ${near.label}` : null);
    if (near && input.justPressed('KeyE')) near.onInteract();
  }
}
