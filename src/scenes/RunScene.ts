import { BoxGeometry, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import type { SceneParams } from '../app/SceneManager';
import incursions from '../data/incursions.placeholder.json';
import { rollRunLoot } from '../meta';
import { BlockoutScene, type CameraRig } from './BlockoutScene';
import type { Box } from './collide';

const ROOM = { halfX: 14, halfZ: 10 };
const EXIT = { x: 0, z: -7, r: 2 };
const CAMERA: CameraRig = { x: 0, y: 24, z: 20, lookAt: { x: 0, y: 0, z: 0 }, fov: 38 };

/** Block-out run room. Placeholder: walk to the exit pad to return to town. Real rooms come with rex's incursion data. */
export class RunScene extends BlockoutScene {
  readonly id = 'run' as const;
  label = 'Run';
  private tint = '#5b6068';
  private incursionId = '';
  private boxes: Box[] = [{ x: 6, z: 2, hx: 1.5, hz: 1.5 }];

  protected background = () => '#1c1f24';
  protected rig = () => CAMERA;

  protected build(params: SceneParams): void {
    this.incursionId = String(params.incursion ?? '');
    const inc = incursions.find((i) => i.id === params.incursion);
    this.tint = inc?.tint ?? this.tint;
    this.label = inc ? `Run: ${inc.name}` : 'Run';

    const floor = new Mesh(
      new PlaneGeometry(ROOM.halfX * 2, ROOM.halfZ * 2),
      new MeshStandardMaterial({ color: this.tint }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.three.add(floor);

    for (const b of this.boxes) {
      const m = new Mesh(new BoxGeometry(b.hx * 2, 2, b.hz * 2), new MeshStandardMaterial({ color: '#777c85' }));
      m.position.set(b.x, 1, b.z);
      this.three.add(m);
    }

    const pad = new Mesh(new PlaneGeometry(EXIT.r * 2, EXIT.r * 2), new MeshStandardMaterial({ color: '#4cc07a' }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(EXIT.x, 0.02, EXIT.z);
    this.three.add(pad);

    this.mover.reset(0, 7);
  }

  override exit(): void {
    this.ctx.prompt.show(null);
    super.exit();
  }

  update(dt: number): void {
    this.mover.step(dt, this.ctx.input.moveAxis(), { boxes: this.boxes, circles: [], ...ROOM });
    const onPad = Math.abs(this.mover.x - EXIT.x) < EXIT.r && Math.abs(this.mover.z - EXIT.z) < EXIT.r;
    this.ctx.prompt.show(onPad ? 'E: return to town' : null);
    if (onPad && this.ctx.input.justPressed('KeyE')) {
      // Placeholder win until the real rooms and boss exist: roll the incursion's loot budget and show the summary.
      const { town, ui } = this.ctx;
      const loot = town.meta.incursions.has(this.incursionId) ? rollRunLoot(town.meta, this.incursionId) : {};
      ui.endRun({ incursion: this.incursionId, won: true, loot }, () => this.ctx.go('town'));
    }
  }
}
