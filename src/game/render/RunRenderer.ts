import * as THREE from 'three';
import { ScreenFx, ScreenOverlay } from './ScreenFx';
import { ActionController, type Character, type SkillAction } from '../../core';
import type { Game } from '../boot';
import { CameraShake } from '../camera/CameraShake';
import type { FeelSink } from '../combat/CombatWorld';
import { HealthComponent } from '../combat/HealthComponent';
import { MoverComponent } from '../MoverComponent';
import type { PhysicsWorld } from '../physics/World';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { Animator } from './Animator';
import { ClipPlayer } from './ClipPlayer';
import { Fx } from './Fx';
import { GroundAoe } from './GroundAoe';
import { Hazards } from './Hazards';
import { DnaOrbs } from './DnaOrbs';
import { FALLBACK_MODEL, buildBody, disposeBody, primaryMaterial } from './Model';
import { Particles } from './Particles';
import { Shockring } from './Shockring';
import { Smear } from './Smear';
import { Trails } from './Trails';

/** A character's body in the scene and what animates it. */
interface View {
  group: THREE.Group;
  shadow: THREE.Mesh;
  anim: Animator;
  clips?: ClipPlayer;
  moveSpeed: number;
  breathe?: (t: number) => void;
  /** off the `damaged` listener, so a dropped view doesn't keep the character's events alive */
  off: () => void;
}

/** the radius (m) the `slam` particle recipe is drawn for */
const SLAM_RADIUS = 3.2;

/** A CPU rasteriser (SwiftShader, llvmpipe, ...): particles, lights and post would make it crawl. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|software|softpipe|microsoft basic render/i.test(name);
}

/** `?lowfx` forces the cheap look, `?fx` forces the full one, otherwise software rendering (headless CI) gets the cheap one. */
export function wantsLowFx(search: string, renderer: THREE.WebGLRenderer): boolean {
  const q = new URLSearchParams(search);
  if (q.has('lowfx')) return true;
  if (q.has('fx')) return false;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return isSoftwareRenderer(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '');
}

export interface RunRendererOptions {
  /** `?lowfx`: no heavy particles or kill light (software renderers) */
  lowfx?: boolean;
  /** sound is not drawn: whoever owns audio gets the sfx calls */
  sfx?: FeelSink['sfx'];
  /** the game canvas: with it the player's hurt vignette and low-HP pulse are drawn over it (without it the state still runs) */
  screenCanvas?: HTMLElement;
}

const FLASH_TIME = 0.18;
const FLASH_OPACITY = 0.85;

/**
 * Draws the fight: a body model + animation + shadow for every character in the combat world, the swing smears and flat
 * strike wedges, hit flashes and numbers (Fx), particles, projectile/ring/lob/zone views, trails and screen shake.
 * `feel` is what the combat world writes to; hand it to `bootGame` first, then `attach` the game it returns.
 */
export class RunRenderer {
  readonly shakeOffset = new THREE.Vector3();
  readonly feel: FeelSink;

  private game!: Game;
  private world!: PhysicsWorld;
  private particles!: Particles;
  private fx!: Fx;
  private smear!: Smear;
  private ring!: Shockring;
  private trails!: Trails;
  private dnaOrbs!: DnaOrbs;
  private lootOrbs!: DnaOrbs;
  private hazards!: Hazards;
  private groundAoe!: GroundAoe;
  private readonly shake = new CameraShake();
  private screen!: ScreenFx;
  private overlay: ScreenOverlay | null = null;
  private readonly views = new Map<Character, View>();
  private readonly transientViews = new Map<object, THREE.Mesh>();
  private flashes: { holder: THREE.Group; age: number }[] = [];
  private readonly shadowGeo = new THREE.CircleGeometry(1, 20);
  private readonly lerped = new THREE.Vector3();
  private modelSeed = 1;
  private clock = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly opts: RunRendererOptions = {},
  ) {
    this.feel = {
      shake: (amount) => this.shake.add(amount),
      fx: (name, ch, info) => this.fx?.play(name, ch, info),
      sfx: (name, info) => opts.sfx?.(name, info),
      vfx: (name, at, info) => this.strikeVfx(name, at, info),
    };
  }

  /** The game the feel sink was handed to is booted: build the parts that read its tuning. */
  attach(game: Game, world: PhysicsWorld): void {
    this.game = game;
    this.world = world;
    const { store } = game;
    const tuning = () => store.content.tuning;
    const lowfx = this.opts.lowfx ?? false;
    this.particles = new Particles(this.scene, tuning().particles, { lowfx });
    this.screen = new ScreenFx(() => tuning().screen);
    if (this.opts.screenCanvas) this.overlay = new ScreenOverlay(this.screen, this.opts.screenCanvas, () => tuning().screen.hurt.color);
    this.fx = new Fx(this.scene, {
      particles: this.particles,
      killPop: () => tuning().killpop,
      impact: () => tuning().impact,
      ribbon: (name, at, length, yaw, color) => this.smear?.spawn(name, at, length, 0, yaw, color),
      telegraph: () => tuning().telegraph,
      afterimage: () => tuning().afterimage,
      hitFlash: () => tuning().readability.hitFlash,
      liquid: () => tuning().liquid,
      light: !lowfx,
    });
    this.ring = new Shockring(this.scene);
    this.groundAoe = new GroundAoe(this.scene, () => tuning().groundaoe, this.particles, (amount) => this.shake.add(amount), lowfx);
    this.smear = new Smear(this.scene, () => tuning().smear, { particles: this.particles, textureUrl: `${import.meta.env.BASE_URL}vfx/slash_ribbons.png` });
    this.trails = new Trails(this.scene, () => tuning().trails);
    this.dnaOrbs = new DnaOrbs(this.scene, () => tuning().trails);
    // resource drops reuse the orb at a smaller size; the colour is the resource's
    this.lootOrbs = new DnaOrbs(this.scene, () => ({ ...tuning().trails, orb: { ...tuning().trails.orb, brighten: 0.05, radius: tuning().trails.orb.radius * 0.7, glow: tuning().trails.orb.glow * 0.7, bead: { ...tuning().trails.orb.bead, orbit: 0 } } }));
    this.hazards = new Hazards(this.scene, () => tuning().telegraph, this.particles, (l) => l.ctx.ch.find(HealthComponent)?.team === 'player', () => tuning().liquid);
  }

  /** Draw everything at `alpha` between ticks; `dt` is real time (animation, particles and shake play through hitstop). */
  render(alpha: number, dt: number): void {
    const { combat } = this.game;
    this.clock += dt;
    const live = combat.characters;
    for (const ch of live) if (!this.views.has(ch)) this.views.set(ch, this.makeView(ch));
    for (const [ch, v] of this.views) {
      if (!live.has(ch)) {
        this.dropView(ch, v);
        continue;
      }
      const rb = ch.get(RigidbodyComponent);
      const mover = ch.get(MoverComponent);
      this.lerped.lerpVectors(rb.prevPosition, rb.position, alpha);
      v.group.position.copy(this.lerped);
      v.group.rotation.y = mover.facingAngle;
      v.breathe?.(this.clock);
      const turn = ch.get(ActionController).current as SkillAction | null;
      v.anim.update(dt, {
        facing: mover.facingAngle,
        vx: rb.velocity.x,
        vy: rb.velocity.y,
        vz: rb.velocity.z,
        grounded: rb.grounded,
        state: turn?.state ? { name: turn.state.name, anim: turn.state.anim, progress: turn.stateProgress } : null,
      });
      // a burrower below the floor shows as a low bump tracking you
      if (ch.tags.has('underground')) (v.group.userData.squash as THREE.Object3D).scale.set(1.15, 0.22, 1.15);
      v.clips?.update(dt, {
        speed: Math.hypot(rb.velocity.x, rb.velocity.z) / v.moveSpeed,
        grounded: rb.grounded,
        skill: turn ? { id: turn.id, def: turn.def } : null,
      });
      const ground = this.world.surfaceBelow(this.lerped);
      v.shadow.position.set(this.lerped.x, ground + 0.03, this.lerped.z);
      v.shadow.scale.setScalar(rb.radius * 1.1 * Math.max(0.4, 1 - (this.lerped.y - ground) * 0.12));
      const health = ch.find(HealthComponent);
      if (health?.team === 'player') {
        this.screen.setHp(health.hp / health.maxHp);
        const held = turn;
        this.fx.setCharge(ch, held?.vars.charge ?? 0);
      }
    }
    this.screen.update(dt);
    this.overlay?.draw();
    this.fx.update(dt);
    this.particles.update(dt);
    this.groundAoe.update(dt);
    this.smear.update(dt);
    this.ring.update(dt);
    const { transients } = combat;
    this.trails.track('projectile', [...transients.projectiles, ...transients.lobs], dt, this.camera);
    this.trails.update(dt);
    this.hazards.sync(transients.lobs, transients.zones, dt, this.clock);
    this.syncTransients();
    this.updateFlashes(dt);
    this.shake.update(dt, this.shakeOffset);
  }

  /** The drops on the floor this frame: DNA orbs (with magnet tails) and resource orbs. Call after `render`. */
  drops(dna: Iterable<{ x: number; y: number; z: number; color?: string }>, loot: Iterable<{ x: number; y: number; z: number; color?: string }>, dt: number): void {
    this.dnaOrbs.sync(dna, this.clock);
    this.lootOrbs.sync(loot, this.clock);
    this.trails.track('dna', dna, dt, this.camera);
  }

  /** DNA reached the cell: the pop ring and the pickup particles. */
  dnaLanded(at: { x: number; y: number; z: number }): void {
    this.trails.land(at);
    this.fx.pickup(at);
  }

  /** The camera the trails face; set by the scene each frame. */
  camera: THREE.Camera = new THREE.PerspectiveCamera();

  dispose(): void {
    this.dnaOrbs.sync([], 0);
    this.lootOrbs.sync([], 0);
    for (const [ch, v] of this.views) this.dropView(ch, v);
    for (const m of this.transientViews.values()) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.transientViews.clear();
    for (const f of this.flashes) this.scene.remove(f.holder);
    this.flashes = [];
    this.hazards?.clear();
    this.overlay?.dispose();
    this.groundAoe?.clear();
    this.shadowGeo.dispose();
  }

  /** Views alive now (tests). */
  get count(): number {
    return this.views.size;
  }

  viewOf(ch: Character): THREE.Group | undefined {
    return this.views.get(ch)?.group;
  }

  private makeView(ch: Character): View {
    const { store } = this.game;
    const def = store.content.characters.get(ch.defId);
    const rb = ch.get(RigidbodyComponent);
    const mover = ch.get(MoverComponent);
    const r = rb.radius;
    const group = new THREE.Group();
    // The hit squash scales this inner group (pivot at the feet), leaving `group` to swell/pop.
    const body3d = new THREE.Group();
    group.userData.squash = body3d;
    const moveSpeed = Math.max(0.5, def?.stats.moveSpeed ?? 1);
    const anim = new Animator(group, body3d, () => store.content.tuning.anim, def?.model?.anim, r, def?.stats.moveSpeed ?? 1, Math.random());
    const cell = buildBody(def?.model ?? FALLBACK_MODEL, r, this.modelSeed++, body3d);
    const cellMat = primaryMaterial(cell);
    group.userData.color = def?.model?.glb ? def.model.color : undefined; // GLB materials are textured: splats and gibs take the data colour
    anim.bindNodes();
    const ud = cell.userData as { clips?: THREE.AnimationClip[]; clipRoot?: THREE.Object3D; clipNames?: Record<string, string> };
    const clips = ud.clips && ud.clipRoot && new ClipPlayer(ud.clipRoot, ud.clips, () => store.content.tuning.clips, ud.clipNames);
    this.scene.add(group);
    this.fx.bind(ch, group);

    const shadow = new THREE.Mesh(this.shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    this.scene.add(shadow);

    const pulse = def?.model?.pulse;
    // Every hit reads, whatever dealt it: flash, squash, sparks, number (skills add hitstop/shake on top).
    const off = ch.events.on('damaged', (e) => {
      if (e.tags.includes('silent')) return;
      const quiet = e.tags.some((t) => t === 'dot' || t === 'self');
      this.fx.hit(ch, { amount: e.amount, dir: e.dir, onPlayer: def?.team === 'player', quiet, mul: e.mul, weight: def?.tags?.includes('boss') ? 'boss' : e.weight });
      if (!quiet && def?.team === 'player') this.shake.add(this.screen.hurt(e.amount));
      if (!quiet) anim.hit(e.dir, mover.facingAngle, Math.min(1.6, 0.6 + e.amount / 25));
    });
    return {
      group,
      shadow,
      anim,
      ...(clips ? { clips } : {}),
      moveSpeed,
      ...(pulse
        ? {
            breathe: (t: number) => {
              const s = Math.sin(t * pulse.hz * Math.PI * 2);
              cell.scale.setScalar(1 + pulse.amount * s);
              cellMat.emissiveIntensity = (pulse.glow ?? 0) * (0.5 + 0.5 * s);
            },
          }
        : {}),
      off: typeof off === 'function' ? off : () => {},
    };
  }

  private dropView(ch: Character, v: View): void {
    v.off();
    this.fx.unbind(ch);
    this.scene.remove(v.group, v.shadow);
    v.clips?.dispose();
    disposeBody(v.group);
    (v.shadow.material as THREE.Material).dispose();
    this.views.delete(ch);
  }

  /**
   * A strike's shape on the floor, from its cue. A smear look draws a swing or stab (a `line` shape sets its reach and
   * width); a name that is a particle recipe plays at the shape's size (ground AOE: ring + dust); the flat shape that
   * hit fades out as the fallback, so what is drawn is always where it hurt.
   */
  private strikeVfx(
    name: string,
    at: { x: number; y: number; z: number },
    { radius, arc, yaw, color, shape, width, weight }: { radius: number; arc: number; yaw: number; color?: string; shape?: string; width?: number; weight?: string },
  ): void {
    // a ground slam (data/tuning/groundaoe.json): crack decal, ring, dust and debris instead of the flat flash
    if (this.groundAoe?.has(name)) return this.groundAoe.play(name, at, radius, color);
    // the slam: sparks, debris, dust and the Shockring floor ring drawn at the real radius (3.2 m for the plain one)
    if (name === 'slam' && this.particles.has(name)) {
      this.ring.spawn(at, radius, color);
      this.particles.emit(name, { x: at.x, y: at.y + 0.02, z: at.z }, { color, scale: radius / SLAM_RADIUS });
      return;
    }
    if (!this.smear) return;
    const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
    if (this.smear.has(name)) {
      // the blade's sparks, air wisps and flash fly out ahead of the smear, in the swing's colour
      this.particles.emit('swing_burst', { x: at.x + f.x * radius * 0.6, y: at.y, z: at.z + f.z * radius * 0.6 }, { dir: f, color, scale: Math.max(0.7, radius / 2) });
      return this.smear.spawn(name, at, radius, arc, yaw, color, shape === 'rect' ? width : undefined);
    }
    if ((shape === 'circle' || shape === 'ring') && this.particles.has(name)) {
      // ground AOE: the recipe's ring grows to the shape's edge (a scale of 1 spreads to about 3.2 m), heavy ones kick up dust
      const s = Math.max(0.3, radius / 3.2);
      this.particles.emit(name, at, { color, scale: s });
      if (weight === 'heavy' || weight === 'finisher' || weight === 'boss') this.particles.emit('dust', at, { scale: s });
      return;
    }
    const holder = new THREE.Group();
    holder.position.set(at.x, at.y + 0.1, at.z);
    holder.rotation.y = yaw;
    let geo: THREE.BufferGeometry;
    if (shape === 'rect') {
      geo = new THREE.PlaneGeometry(width ?? 1, radius);
      geo.translate(0, -radius / 2, 0); // -Y becomes +Z once laid flat
      geo.rotateX(-Math.PI / 2);
    } else {
      const rad = THREE.MathUtils.degToRad(Math.min(arc, 360));
      // CircleGeometry lies in XY from +X. Rotating -90 deg about X sends -Y to +Z, so centre the wedge on -Y to land on the facing.
      geo = new THREE.CircleGeometry(radius, 32, -Math.PI / 2 - rad / 2, rad);
      geo.rotateX(-Math.PI / 2);
    }
    const mat = new THREE.MeshBasicMaterial({ color: color ?? '#ffffff', transparent: true, opacity: FLASH_OPACITY, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    holder.add(new THREE.Mesh(geo, mat));
    this.scene.add(holder);
    this.flashes.push({ holder, age: 0 });
  }

  private updateFlashes(dt: number): void {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      f.age += dt;
      const m = f.holder.children[0] as THREE.Mesh;
      (m.material as THREE.MeshBasicMaterial).opacity = FLASH_OPACITY * Math.max(0, 1 - f.age / FLASH_TIME);
      if (f.age >= FLASH_TIME) {
        this.scene.remove(f.holder);
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        this.flashes.splice(i, 1);
      }
    }
  }

  /** Projectiles and rings are drawn straight from the sim lists: one mesh each, made on first sight, dropped when the sim drops them. */
  private syncTransients(): void {
    const { transients } = this.game.combat;
    const live = new Set<object>();
    const mesh = (key: object, make: () => THREE.Mesh) => {
      live.add(key);
      let m = this.transientViews.get(key);
      if (!m) this.transientViews.set(key, (m = make()));
      return m;
    };
    for (const p of transients.projectiles) {
      const m = mesh(p, () => {
        const made = new THREE.Mesh(new THREE.SphereGeometry(p.size, 12, 8), new THREE.MeshBasicMaterial({ color: p.color ?? '#ffffff' }));
        this.scene.add(made);
        return made;
      });
      m.position.set(p.x, p.y, p.z);
      m.scale.setScalar(p.homing > 0 ? 1 + 0.12 * Math.sin(p.age * 9) : 1); // a homing glob wobbles like jelly
    }
    for (const r of transients.rings) {
      if (r.delay > 0) continue;
      const m = mesh(r, () => {
        const made = new THREE.Mesh(
          new THREE.RingGeometry(0.92, 1, 48),
          new THREE.MeshBasicMaterial({ color: r.color ?? '#ffffff', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
        );
        made.rotation.x = -Math.PI / 2;
        this.scene.add(made);
        return made;
      });
      m.position.set(r.x, r.y + 0.08, r.z);
      m.scale.setScalar(Math.max(0.01, r.front));
      (m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - r.front / r.radius);
    }
    for (const [key, m] of this.transientViews) {
      if (live.has(key)) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      this.transientViews.delete(key);
    }
  }
}
