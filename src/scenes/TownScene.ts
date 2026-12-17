import {
  AmbientLight,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene as ThreeScene,
} from 'three';
import type { AppContext, Scene } from '../app/SceneManager';
import { clampToBounds, pushOutOfBox, pushOutOfCircle } from './collide';
import layout from './town.layout.json';

const MOVE_SPEED = 7;
const PLAYER_RADIUS = 0.5;
const PLAYER_HEIGHT = 1.8;
const ACCEL = 60;

/** Fixed, pulled-back camera framing the whole town. Not tied to the player. */
const CAMERA = { x: 0, y: 30, z: 26, lookAt: { x: 0, y: 0, z: 1 }, fov: 38 };

export interface TownState {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Block-out hub: grey ground, boxes for buildings, a cylinder Tree, one capsule NPC. */
export class TownScene implements Scene {
  readonly id = 'town' as const;
  readonly label = 'Town';

  private ctx!: AppContext;
  private three = new ThreeScene();
  private camera = new PerspectiveCamera(CAMERA.fov, 16 / 9, 0.1, 200);
  private player!: Mesh;
  /** Previous-step position, for render interpolation. */
  private prev = { x: 0, z: 0 };
  readonly state: TownState = { x: 0, z: 0, vx: 0, vz: 0 };

  enter(ctx: AppContext): void {
    this.ctx = ctx;
    const t = this.three;
    t.background = new Color('#2b2f36');
    t.fog = new Fog('#2b2f36', 60, 120);
    t.add(new AmbientLight('#ffffff', 0.9));
    const sun = new DirectionalLight('#ffffff', 1.6);
    sun.position.set(-12, 24, 10);
    t.add(sun);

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

    const npc = new Mesh(
      new CapsuleGeometry(PLAYER_RADIUS, PLAYER_HEIGHT - PLAYER_RADIUS * 2, 4, 12),
      new MeshStandardMaterial({ color: '#d9b84a' }),
    );
    npc.position.set(layout.npc.x, PLAYER_HEIGHT / 2, layout.npc.z);
    t.add(npc);

    this.player = new Mesh(
      new CapsuleGeometry(PLAYER_RADIUS, PLAYER_HEIGHT - PLAYER_RADIUS * 2, 4, 12),
      new MeshStandardMaterial({ color: '#f2f4f8' }),
    );
    t.add(this.player);

    Object.assign(this.state, { x: layout.playerStart.x, z: layout.playerStart.z, vx: 0, vz: 0 });
    this.prev = { x: this.state.x, z: this.state.z };

    this.camera.position.set(CAMERA.x, CAMERA.y, CAMERA.z);
    this.camera.lookAt(CAMERA.lookAt.x, CAMERA.lookAt.y, CAMERA.lookAt.z);
  }

  update(dt: number): void {
    const s = this.state;
    this.prev = { x: s.x, z: s.z };

    // Fixed camera looks down -z, so "up the screen" is -z.
    const a = this.ctx.input.moveAxis();
    const tx = a.x * MOVE_SPEED;
    const tz = -a.y * MOVE_SPEED;
    s.vx = approach(s.vx, tx, ACCEL * dt);
    s.vz = approach(s.vz, tz, ACCEL * dt);

    let p = { x: s.x + s.vx * dt, z: s.z + s.vz * dt, r: PLAYER_RADIUS };
    for (const b of layout.buildings) {
      p = { ...p, ...pushOutOfBox(p, { x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2 }) };
    }
    p = { ...p, ...pushOutOfCircle(p, { x: layout.tree.x, z: layout.tree.z, r: layout.tree.radius }) };
    p = { ...p, ...clampToBounds(p, layout.bounds.halfX, layout.bounds.halfZ) };
    s.x = p.x;
    s.z = p.z;
  }

  render(alpha: number, aspect: number): void {
    this.player.position.set(
      this.prev.x + (this.state.x - this.prev.x) * alpha,
      PLAYER_HEIGHT / 2,
      this.prev.z + (this.state.z - this.prev.z) * alpha,
    );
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

function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
}
