import {
  AmbientLight,
  CapsuleGeometry,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  MeshStandardMaterial,
  type PerspectiveCamera,
  Scene as ThreeScene,
  Vector3,
} from 'three';
import type { AppContext, Scene, SceneId, SceneParams } from '../app/SceneManager';
import { TUNING } from '../core/content/schema';
import { IsoCamera } from '../game/camera/IsoCamera';
import { PlayerMover } from '../game/PlayerMover';
import cameraData from '../../data/tuning/camera.json';
import { ColliderOverlay, type ColliderShapes } from '../debug/ColliderOverlay';

export const PLAYER_RADIUS = 0.5;
export const PLAYER_HEIGHT = 1.8;

/** data/tuning/camera.json: the follow camera's angle, distance, fov, follow speed and edge margin (yawDeg must stay 0: input is screen-up = -z). */
const CAMERA = TUNING.camera.parse(cameraData);

/** A fixed camera placement (room framing helpers still use it). */
export interface CameraRig {
  x: number;
  y: number;
  z: number;
  lookAt: { x: number; y: number; z: number };
  fov: number;
}

/**
 * Shared base for the walkable block-out scenes (town, run rooms): a three scene with
 * lights, a capsule player on a PlayerMover, and a fixed-angle camera that follows the player. Subclasses fill the world.
 */
export abstract class BlockoutScene implements Scene {
  abstract readonly id: SceneId;
  abstract label: string;

  protected ctx!: AppContext;
  protected three = new ThreeScene();
  protected iso = new IsoCamera(16 / 9, CAMERA);
  private lastFrame = 0;
  private focus = new Vector3();
  protected player!: Mesh;
  /** Kept so a scene can retint the lighting (run rooms: per-biome ambient + sun). */
  protected ambient = new AmbientLight('#ffffff', 0.9);
  protected sun = new DirectionalLight('#ffffff', 1.6);
  /** `?dev` / F2: outlines of every solid the player collides with. */
  readonly colliderView = new ColliderOverlay();
  readonly mover = new PlayerMover({ speed: 7, accel: 60, radius: PLAYER_RADIUS });

  protected abstract build(params: SceneParams): void;
  /** The walkable rectangle the camera stays inside, or null for no limit. */
  protected abstract bounds(): { x0: number; x1: number; z0: number; z1: number } | null;
  /** A fixed camera placement that replaces the follow camera (debug overviews), or null. */
  protected overviewRig(): CameraRig | null {
    return null;
  }
  protected abstract background(): string;
  /** What the player collides with right now, for the collider view (null = nothing to show). */
  colliderShapes(): ColliderShapes | null {
    return null;
  }

  enter(ctx: AppContext, params: SceneParams): void {
    this.ctx = ctx;
    const t = this.three;
    t.background = new Color(this.background());
    t.fog = new Fog(this.background(), 60, 120);
    t.add(this.ambient);
    this.sun.position.set(-12, 24, 10);
    t.add(this.sun);
    t.add(this.colliderView.group);

    this.player = capsule('#f2f4f8');
    t.add(this.player);
    this.build(params);

    this.snapCamera();
  }

  protected get camera(): PerspectiveCamera {
    return this.iso.camera;
  }

  /** Jump the camera onto the player (scene start, new room, teleport). Re-reads `bounds()`. */
  protected snapCamera(): void {
    const b = this.bounds();
    if (b) this.iso.setRect(b.x0, b.x1, b.z0, b.z1);
    this.lastFrame = 0;
    this.iso.snapTo(this.focus.set(this.mover.x, 0, this.mover.z));
  }

  /** Screen shake to add to the camera this frame (run rooms: the sim's shake). */
  protected shakeOffset(): Vector3 {
    return NO_SHAKE;
  }

  abstract update(dt: number): void;

  render(alpha: number, aspect: number): void {
    const p = this.mover.at(alpha);
    this.player.position.set(p.x, PLAYER_HEIGHT / 2, p.z);
    const now = performance.now();
    const dt = this.lastFrame ? Math.min(0.1, (now - this.lastFrame) / 1000) : 0;
    this.lastFrame = now;
    this.iso.shakeOffset.copy(this.shakeOffset());
    const ov = this.overviewRig();
    if (ov) {
      const c = this.camera;
      c.fov = ov.fov;
      c.position.set(ov.x, ov.y, ov.z);
      c.lookAt(ov.lookAt.x, ov.lookAt.y, ov.lookAt.z);
      c.updateProjectionMatrix();
    } else this.iso.update(dt, this.focus.set(p.x, 0, p.z));
    if (Math.abs(this.camera.aspect - aspect) > 1e-3) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    if (this.colliderView.on) this.colliderView.update(this.colliderShapes());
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

const NO_SHAKE = new Vector3();

export function capsule(color: string): Mesh {
  return new Mesh(
    new CapsuleGeometry(PLAYER_RADIUS, PLAYER_HEIGHT - PLAYER_RADIUS * 2, 4, 12),
    new MeshStandardMaterial({ color }),
  );
}
