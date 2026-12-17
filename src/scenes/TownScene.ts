import { BoxGeometry, CylinderGeometry, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import type { AppContext } from '../app/SceneManager';
import { BlockoutScene, type CameraRig, PLAYER_HEIGHT, capsule } from './BlockoutScene';
import type { Box, Circle } from './collide';
import layout from './town.layout.json';

/** Fixed, pulled-back camera framing the whole town. Not tied to the player. */
const CAMERA: CameraRig = { x: 0, y: 30, z: 26, lookAt: { x: 0, y: 0, z: 1 }, fov: 38 };
const TREE_REACH = 2.5;

/** Block-out hub: grey ground, boxes for buildings, a cylinder Tree, one capsule NPC. */
export class TownScene extends BlockoutScene {
  readonly id = 'town' as const;
  label = 'Town';
  private boxes: Box[] = layout.buildings.map((b) => ({ x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2 }));
  private circles: Circle[] = [{ x: layout.tree.x, z: layout.tree.z, r: layout.tree.radius }];

  protected background = () => '#2b2f36';
  protected rig = () => CAMERA;

  protected build(): void {
    const t = this.three;
    const ground = new Mesh(
      new PlaneGeometry(layout.bounds.halfX * 2, layout.bounds.halfZ * 2),
      new MeshStandardMaterial({ color: '#5b6068' }),
    );
    ground.rotation.x = -Math.PI / 2;
    t.add(ground);

    const tree = new Mesh(
      new CylinderGeometry(layout.tree.radius, layout.tree.radius, layout.tree.height, 20),
      new MeshStandardMaterial({ color: '#b04a4a' }),
    );
    tree.position.set(layout.tree.x, layout.tree.height / 2, layout.tree.z);
    t.add(tree);

    for (const b of layout.buildings) {
      const m = new Mesh(new BoxGeometry(b.w, b.h, b.d), new MeshStandardMaterial({ color: b.color }));
      m.position.set(b.x, b.h / 2, b.z);
      m.name = b.id;
      t.add(m);
    }

    const npc = capsule('#d9b84a');
    npc.position.set(layout.npc.x, PLAYER_HEIGHT / 2, layout.npc.z);
    t.add(npc);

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

    const nearTree =
      Math.hypot(this.mover.x - layout.tree.x, this.mover.z - layout.tree.z) < layout.tree.radius + TREE_REACH;
    this.ctx.prompt.show(nearTree ? 'E: open the Tree (body map)' : null);
    if (nearTree && input.justPressed('KeyE')) this.ctx.go('map');
  }
}
