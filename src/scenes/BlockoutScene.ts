import {
  AmbientLight,
  CapsuleGeometry,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene as ThreeScene,
} from 'three';
import type { AppContext, Scene, SceneId, SceneParams } from '../app/SceneManager';
import { PlayerMover } from '../game/PlayerMover';

export const PLAYER_RADIUS = 0.5;
export const PLAYER_HEIGHT = 1.8;

export interface CameraRig {
  x: number;
  y: number;
  z: number;
  lookAt: { x: number; y: number; z: number };
  fov: number;
}

/**
 * Shared base for the walkable block-out scenes (town, run rooms): a three scene with
 * lights, a capsule player on a PlayerMover, and a fixed camera. Subclasses fill the world.
 */
export abstract class BlockoutScene implements Scene {
  abstract readonly id: SceneId;
  abstract label: string;

  protected ctx!: AppContext;
  protected three = new ThreeScene();
  protected camera = new PerspectiveCamera(38, 16 / 9, 0.1, 200);
  protected player!: Mesh;
  /** Kept so a scene can retint the lighting (run rooms: per-biome ambient + sun). */
  protected ambient = new AmbientLight('#ffffff', 0.9);
  protected sun = new DirectionalLight('#ffffff', 1.6);
  readonly mover = new PlayerMover({ speed: 7, accel: 60, radius: PLAYER_RADIUS });

  protected abstract build(params: SceneParams): void;
  protected abstract rig(): CameraRig;
  protected abstract background(): string;

  enter(ctx: AppContext, params: SceneParams): void {
    this.ctx = ctx;
    const t = this.three;
    t.background = new Color(this.background());
    t.fog = new Fog(this.background(), 60, 120);
    t.add(this.ambient);
    this.sun.position.set(-12, 24, 10);
    t.add(this.sun);

    this.player = capsule('#f2f4f8');
    t.add(this.player);
    this.build(params);

    this.applyRig();
  }

  /** (Re)place the fixed camera from `rig()`. Run rooms call it when the room changes size. */
  protected applyRig(): void {
    const r = this.rig();
    this.camera.fov = r.fov;
    this.camera.position.set(r.x, r.y, r.z);
    this.camera.lookAt(r.lookAt.x, r.lookAt.y, r.lookAt.z);
    this.camera.updateProjectionMatrix();
  }

  abstract update(dt: number): void;

  render(alpha: number, aspect: number): void {
    const p = this.mover.at(alpha);
    this.player.position.set(p.x, PLAYER_HEIGHT / 2, p.z);
    if (Math.abs(this.camera.aspect - aspect) > 1e-3) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.ctx.renderer.render(this.three, this.camera);
  }

  exit(): void {
    this.three.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as MeshStandardMaterial).dispose();
      }
    });
    this.three.clear();
  }
}

export function capsule(color: string): Mesh {
  return new Mesh(
    new CapsuleGeometry(PLAYER_RADIUS, PLAYER_HEIGHT - PLAYER_RADIUS * 2, 4, 12),
    new MeshStandardMaterial({ color }),
  );
}
