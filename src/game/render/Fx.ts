import * as THREE from 'three';
import { ActionController, type Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { LiquidPool, liquidLook } from './Liquid';
import type { Particles } from './Particles';
import { TelegraphMark, telegraphShape, type ShapeSpec } from './Telegraph';
import type { AdaptTuning, AfterimageTuning, ImpactTuning, ImpactWeight, KillPopTuning, LiquidTuning, ReadabilityTuning, TelegraphTuning } from '../../core/content/schema';

/** `shape`, `radius`, `arc`, `width`, `length`, `inner`, `outer`: a telegraph's danger zone, the attack's real hit area (see ShapeSpec). */
export interface FxInfo extends ShapeSpec {
  duration?: number;
  color?: string;
}

/** A timed visual with its own cleanup. `t` runs 0..1 over `life`. */
interface Timed {
  age: number;
  life: number;
  tick(t: number, dt: number): void;
  end(): void;
}

interface Bound {
  view: THREE.Group;
  /** the body's own materials, tinted by flashes */
  mats: THREE.MeshStandardMaterial[];
  color: THREE.Color;
  /** the materials' own opacity at bind, which a flash raises and restores (overlapping flashes must not drift it) */
  opacity: number[];
  /** the materials' own base colour at bind, which a flash's body tint lerps from and restores */
  baseColor: THREE.Color[];
  /** each material's own `transparent` at bind, which dimming turns on and puts back */
  transparent: boolean[];
  /** flashes playing on the body: while one is, the body stays solid and dimming waits */
  flashing: number;
  /** the fraction of its own opacity the body is dimmed to (1 = not dimmed) */
  dim: number;
  /** the body's opacity is currently ours (dim applied), so it must be put back once */
  dimmed: boolean;
  /** charge build-up currently drawn (0..1), so it only resets once */
  charge: number;
  /** inner group the hit squash scales (feet pivot), so it never fights swell/pop on `view` */
  squash: THREE.Object3D | null;
  /** half the body's height at bind, where hit sparks start */
  mid: number;
  /** the way the last hit travelled, so a kill splatters away from the killer */
  lastDir: { x: number; z: number } | null;
}

/** What the hit look needs from a `damaged` event. */
export interface HitInfo {
  amount: number;
  dir: { x: number; z: number };
  /** the player got hit: red number, no sparks */
  onPlayer: boolean;
  /** damage over time / self damage: just the number, small */
  quiet: boolean;
  /** the resist multiplier the hit met: below 1 shows a grey "resist", above 1 reads as a big hit (default 1) */
  mul?: number;
  /** the hit's weight; without it the damage picks one (data/tuning/impact.json) */
  weight?: ImpactWeight;
}

const DISC = new THREE.CircleGeometry(0.4, 16);
const STREAK = new THREE.PlaneGeometry(1, 1);
const GHOST = new THREE.SphereGeometry(1, 20, 14);
const CHUNK = new THREE.IcosahedronGeometry(1, 0);
const STAIN = new THREE.CircleGeometry(1, 20);
/** How long goo stains stay on the floor before fading (s). */
const STAIN_LIFE = 4;
/** Oldest stains go first past this many, so a big wave can't flood the floor. */
const MAX_STAINS = 160;
/** A liquid spill is a shader mesh, so fewer are kept. */
const MAX_LIQUID_STAINS = 72;
/** Hits at or above this read as big: gold number, bigger burst. */
const BIG_HIT = 25;
/** hit looks when no data is given (data/tuning/impact.json is the real one) */
const IMPACT_TIERS: ImpactTuning['tiers'] = {
  light: { recipe: 'hit', squash: 0.22 },
  heavy: { recipe: 'hit_big', squash: 0.32 },
  finisher: { recipe: 'hit_big', squash: 0.32 },
  boss: { recipe: 'hit_big', squash: 0.32 },
};
/** the player's hit flash when no data is given (data/tuning/readability.json `hitFlash` is the real one) */
const HIT_FLASH = { color: '#ff4a10', peak: 0.8, duration: 0.15, rimMul: 0.25, bodyTint: 0.85 };

/**
 * The named `vfx` effects (flash_white, flash_red, swell, pop, streak, dust_puff, telegraph),
 * drawn on characters and the floor. Real-time, so it plays through hitstop.
 * Skills name the look and the duration; this only knows how each look is drawn.
 */
export class Fx {
  private bound = new Map<Character, Bound>();
  private timed: Timed[] = [];
  /** characters with a telegraph still winding up (not cut) */
  private telegraphs = new Set<{ ch: Character; live: boolean }>();
  /** running time, the wobble clock of the liquid spills */
  private clock = 0;
  private stains: { m: THREE.Mesh; mat: THREE.Material; gone: boolean; pool?: LiquidPool }[] = [];

  /** the shared kill light: one PointLight for the life of the scene, so the shader's light count never changes mid-fight */
  private glow: { light: THREE.PointLight; age: number; time: number; peak: number } | null = null;

  private killPop?: () => KillPopTuning;
  private impactLook?: () => ImpactTuning;
  private ribbon?: (name: string, at: { x: number; y: number; z: number }, length: number, yaw: number, color?: string) => void;
  private telegraphLook?: () => TelegraphTuning;
  private afterimage?: () => AfterimageTuning;
  private hitFlash?: () => ReadabilityTuning['hitFlash'];
  /** the liquid look (data/tuning/liquid.json): death spills are real liquid, spreading and wobbling; without it they are flat discs */
  private liquid?: () => LiquidTuning;
  /** the sprite bursts (data/tuning/particles.json); without it the effects that are only sprites draw nothing */
  private particles?: Pick<Particles, 'emit'>;

  /**
   * `killPop`, `telegraph` and `afterimage` are the data for those vfx (without them the vfx draw nothing); `light` false skips
   * the kill point light (?lowfx).
   */
  constructor(
    private scene: THREE.Scene,
    opts: { killPop?: () => KillPopTuning; impact?: () => ImpactTuning; ribbon?: (name: string, at: { x: number; y: number; z: number }, length: number, yaw: number, color?: string) => void; telegraph?: () => TelegraphTuning; afterimage?: () => AfterimageTuning; hitFlash?: () => ReadabilityTuning['hitFlash']; liquid?: () => LiquidTuning; light?: boolean; particles?: Pick<Particles, 'emit'> } = {},
  ) {
    this.killPop = opts.killPop;
    this.impactLook = opts.impact;
    this.ribbon = opts.ribbon;
    this.telegraphLook = opts.telegraph;
    this.afterimage = opts.afterimage;
    this.hitFlash = opts.hitFlash;
    this.liquid = opts.liquid;
    this.particles = opts.particles;
    if (opts.killPop && opts.light) {
      const l = new THREE.PointLight('#ffffff', 0, opts.killPop().light.distance, 2);
      scene.add(l);
      this.glow = { light: l, age: 1, time: 1, peak: 0 };
    }
  }

  /**
   * Compile the kill vfx shaders once up front (dummy meshes in the scene for one `compile`), so the first death of a run
   * doesn't stall the frame on a GPU shader build (a 300 ms hitch on Metal).
   */
  warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const mats = [
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true }),
      new THREE.MeshStandardMaterial({ roughness: 0.35, flatShading: true }),
    ];
    const meshes = mats.map((m) => {
      const mesh = new THREE.Mesh(DISC, m);
      mesh.position.y = -100;
      this.scene.add(mesh);
      return mesh;
    });
    renderer.compile(this.scene, camera);
    for (const m of meshes) this.scene.remove(m);
    for (const m of mats) m.dispose();
  }

  bind(ch: Character, view: THREE.Group): void {
    const mats: THREE.MeshStandardMaterial[] = [];
    view.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) mats.push(o.material);
    });
    // Binding is also how a revived body comes back: undo what `pop` and the flashes left on it.
    view.scale.setScalar(1);
    for (const m of mats) m.emissiveIntensity = 0;
    const body = mats[0];
    const squash = (view.userData.squash as THREE.Object3D | undefined) ?? null;
    squash?.scale.setScalar(1);
    const mid = new THREE.Box3().setFromObject(view).getSize(new THREE.Vector3()).y / 2 || 0.5;
    this.bound.set(ch, { view, mats, opacity: mats.map((m) => m.opacity), baseColor: mats.map((m) => m.color.clone()), transparent: mats.map((m) => m.transparent), flashing: 0, dim: 1, dimmed: false, color: view.userData.color ? new THREE.Color(view.userData.color as string) : body ? body.color.clone() : new THREE.Color('#ffffff'), charge: 0, squash, mid, lastDir: null });
  }

  /** Is `ch` in the middle of a telegraphed wind-up? Drives the off-screen alert. */
  isTelegraphing(ch: Character): boolean {
    for (const t of this.telegraphs) if (t.ch === ch && t.live) return true;
    return false;
  }

  unbind(ch: Character): void {
    this.bound.delete(ch);
  }

  play(name: string, ch: Character, info: FxInfo): void {
    const b = this.bound.get(ch);
    if (!b) return;
    switch (name) {
      case 'flash_white':
        return this.flash(b, '#ffffff', info.duration ?? 0.12, false);
      case 'flash_red':
        return this.flash(b, '#ff2a2a', info.duration ?? 0.4, true);
      case 'swell':
        return this.swell(b, info.duration ?? 0.4);
      case 'pop':
        return this.pop(b, info.duration ?? 0.25, info.color);
      case 'dash':
        return this.dash(b, info.duration ?? 0.18, info.color, info.radius);
      case 'streak':
        return this.streak(b, info.duration ?? 0.18, info.color);
      case 'afterimage':
        return this.ghosts(b, info.duration ?? 0.18, info.color);
      case 'dust_puff':
        return this.dust(b);
      case 'telegraph':
        return this.telegraph(b, ch, info);
      case 'gibs':
        return this.gibs(b, info.color);
      case 'kill_pop':
        return this.killFlash(b);
    }
  }

  /**
   * Every damage taken, whatever dealt it: white flash, a squash on the body, a spark burst
   * flying the way the hit travelled, and a floating number. Real time, so it plays through hitstop.
   */
  hit(ch: Character, info: HitInfo): void {
    const b = this.bound.get(ch);
    if (!b) return;
    const tier = this.impactTier(info);
    if (info.dir.x || info.dir.z) b.lastDir = { x: info.dir.x, z: info.dir.z };
    this.number(b, info);
    if (info.quiet) return;
    // white on a pale membrane is invisible, so the player flashes warm and the translucent body goes opaque for the flash
    const hf = this.hitFlash?.() ?? HIT_FLASH;
    if (info.onPlayer) this.flash(b, hf.color, hf.duration, false, hf.peak, hf.rimMul, hf.bodyTint);
    else this.flash(b, '#ffffff', 0.18, false, 0.55);
    this.squashBody(b, tier.squash, 0.16);
    if (info.onPlayer) this.particles?.emit('hurt', { x: b.view.position.x, y: b.view.position.y + b.mid, z: b.view.position.z }, { dir: info.dir });
    else this.impact(b, info.dir, tier.recipe);
  }

  /**
   * Charge build-up on the body: swells and glows with `level` (0..1), called every frame.
   * Level 0 puts the body back once; flashes and swell timers own the body otherwise.
   */
  setCharge(ch: Character, level: number): void {
    const b = this.bound.get(ch);
    if (!b) return;
    if (level <= 0) {
      if (b.charge > 0) {
        b.view.scale.setScalar(1);
        for (const m of b.mats) m.emissiveIntensity = 0;
      }
      b.charge = 0;
      return;
    }
    b.charge = level;
    b.view.scale.setScalar(1 + 0.3 * level);
    const c = new THREE.Color('#9ff');
    for (const m of b.mats) {
      m.emissive.copy(c);
      m.emissiveIntensity = 0.15 + 0.6 * level;
    }
  }

  /** A quick pop-out ring of light on the floor under the body: charge reached full. */
  chargeFullPop(ch: Character): void {
    const b = this.bound.get(ch);
    if (!b) return;
    const p = b.view.position;
    this.particles?.emit('charge_full', { x: p.x, y: p.y, z: p.z });
    this.flash(b, '#ffffff', 0.2, false);
  }

  /** The adapt moment: rings of `color` spreading over the floor from the body, and a flash on it. */
  adaptBurst(ch: Character, color: string, ring: AdaptTuning['ring']): void {
    const b = this.bound.get(ch);
    if (!b) return;
    const p = b.view.position;
    this.particles?.emit('adapt', { x: p.x, y: p.y, z: p.z }, { color });
    // `ring` is how many shockwaves, how far apart in time and how wide (data/tuning/adapt.json)
    for (let i = 0; i < ring.count; i++) this.particles?.emit('shockwave', { x: p.x, y: p.y, z: p.z }, { color, scale: ring.to, delay: i * ring.stagger });
    if (ring.flash > 0) this.flash(b, color, ring.flash, false);
  }

  update(dt: number): void {
    this.clock += dt;
    const g = this.glow;
    if (g && g.age < g.time) {
      g.age += dt;
      g.light.intensity = g.peak * Math.max(0, 1 - g.age / g.time);
    }
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const f = this.timed[i]!;
      f.age += dt;
      f.tick(Math.min(1, f.age / f.life), dt);
      if (f.age >= f.life) {
        f.end();
        this.timed.splice(i, 1);
      }
    }
    for (const b of this.bound.values()) this.applyDim(b);
  }

  /**
   * Dim the body to `k` of its own opacity (1 puts it back), e.g. for the i-frame blink: never hidden, and solid
   * while a flash plays, so the flash reads. Applied at the end of `update`, after the flashes have set the body.
   */
  dim(ch: Character, k: number): void {
    const b = this.bound.get(ch);
    if (b) b.dim = Math.min(1, Math.max(0, k));
  }

  private applyDim(b: Bound): void {
    if (b.flashing > 0 || (b.dim >= 1 && !b.dimmed)) return;
    b.dimmed = b.dim < 1;
    b.mats.forEach((m, i) => {
      if (b.dim < 1) m.transparent = true;
      else m.transparent = b.transparent[i]!;
      m.opacity = b.opacity[i]! * b.dim;
    });
  }

  private add(life: number, tick: Timed['tick'], end: Timed['end']): void {
    this.timed.push({ age: 0, life: Math.max(0.01, life), tick, end });
  }

  /** Emissive tint on the body: fades out after a hit (`ramp` false), builds up for a telegraph (`ramp` true). `bodyTint` also lerps the base colour toward `color` (0 = off). */
  private flash(b: Bound, color: string, duration: number, ramp: boolean, peak = 1, rimMul = 1, bodyTint = 0): void {
    const c = new THREE.Color(color);
    const base = b.opacity;
    b.flashing++;
    const rims = rimMul < 1 ? b.mats.map((m) => m.userData.rimScale as { value: number } | undefined).filter((r): r is { value: number } => !!r) : [];
    for (const r of rims) r.value = rimMul;
    this.add(
      duration,
      (t) => {
        const k = ramp ? t : 1 - t;
        b.mats.forEach((m, i) => {
          m.emissive.copy(c);
          m.emissiveIntensity = k * peak;
          if (bodyTint > 0) m.color.copy(b.baseColor[i]!).lerp(c, bodyTint * k);
          if (m.transparent) m.opacity = base[i]! + (1 - base[i]!) * Math.min(1, k * peak);
        });
      },
      () => {
        b.flashing--;
        for (const r of rims) r.value = b.flashing > 0 ? r.value : 1;
        b.mats.forEach((m, i) => {
          m.emissiveIntensity = 0;
          m.opacity = base[i]!;
          if (bodyTint > 0) m.color.copy(b.baseColor[i]!);
        });
      },
    );
  }

  private swell(b: Bound, duration: number): void {
    this.add(
      duration,
      (t) => b.view.scale.setScalar(1 + 0.45 * t * t),
      () => b.view.scale.setScalar(1),
    );
  }

  /** Body shrinks away while a burst of its own colour flies out. */
  private pop(b: Bound, duration: number, color?: string): void {
    const c = color ? new THREE.Color(color) : b.color;
    this.add(
      duration,
      (t) => b.view.scale.setScalar(Math.max(0.001, 1 - t * t)),
      () => b.view.scale.setScalar(0.001),
    );
    const p = b.view.position;
    this.particles?.emit('pop', { x: p.x, y: p.y, z: p.z }, { color: '#' + c.getHexString(), scale: Math.max(0.8, b.mid / 0.55) });
  }

  /** Flattens and widens the body, then springs back with a little overshoot. */
  private squashBody(b: Bound, amount: number, duration: number): void {
    const q = b.squash;
    if (!q) return;
    this.add(
      duration,
      (t) => {
        const k = amount * Math.cos(t * Math.PI * 1.5) * (1 - t);
        q.scale.set(1 + k, 1 - k, 1 + k);
      },
      () => q.scale.setScalar(1),
    );
  }

  /** Flash, burst, sparks and droplets thrown along the hit (recipe `hit` / `hit_big`). */
  /** The impact tier a hit falls in: the caller's weight, else by damage (a resist multiplier above 1 counts as heavy). */
  private impactTier(info: HitInfo): ImpactTuning['tiers'][ImpactWeight] {
    const look = this.impactLook?.();
    const tiers = look?.tiers ?? IMPACT_TIERS;
    if (info.weight) return tiers[info.weight];
    if (look && info.amount >= look.finisherAt) return tiers.finisher;
    return info.amount >= (look?.heavyAt ?? BIG_HIT) || (info.mul ?? 1) > 1 ? tiers.heavy : tiers.light;
  }

  private impact(b: Bound, dir: { x: number; z: number }, recipe: string): void {
    const p = b.view.position;
    this.particles?.emit(recipe, { x: p.x, y: p.y + b.mid, z: p.z }, { dir, color: '#' + b.color.getHexString(), scale: Math.max(0.7, b.mid / 0.55) });
  }

  /** A tip floated over a germ that follows it for `life` seconds (data/tuning/hints.json), popping in and fading out. */
  hint(ch: Character, text: string, color: string, life: number, size = 1, height = 3.2): void {
    const b = this.bound.get(ch);
    if (!b) return;
    const font = '900 52px system-ui, sans-serif';
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    g.font = font;
    // sized to the text so a long tip is never clipped
    const cw = Math.ceil(g.measureText(text).width) + 40;
    canvas.width = cw;
    canvas.height = 96;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.lineJoin = 'round';
    g.strokeStyle = '#1a1020';
    g.strokeText(text, cw / 2, 50);
    g.fillStyle = color;
    g.fillText(text, cw / 2, 50);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 11;
    this.scene.add(sprite);
    const w = (cw / 100) * size;
    this.add(
      life,
      (t) => {
        const pop = t < 0.1 ? 0.6 + (t / 0.1) * 0.5 : t < 0.2 ? 1.1 - ((t - 0.1) / 0.1) * 0.1 : 1;
        sprite.scale.set(w * pop, w * pop * (96 / cw), 1);
        sprite.position.set(b.view.position.x, b.view.position.y + height + 0.15 * Math.sin(t * life * 4), b.view.position.z);
        mat.opacity = t < 0.8 ? 1 : 1 - (t - 0.8) / 0.2;
      },
      () => {
        this.scene.remove(sprite);
        tex.dispose();
        mat.dispose();
      },
    );
  }

  /** The damage as a number that pops up over the body, rises and fades. */
  private number(b: Bound, info: HitInfo): void {
    const resisted = (info.mul ?? 1) < 1;
    const big = !resisted && (info.amount >= BIG_HIT || (info.mul ?? 1) > 1);
    const text = resisted ? 'resist' : String(Math.round(info.amount));
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const g = canvas.getContext('2d')!;
    g.font = resisted ? '900 40px system-ui, sans-serif' : '900 52px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 8;
    g.strokeStyle = '#1a1020';
    g.strokeText(text, 64, 34);
    g.fillStyle = resisted ? '#9aa0a6' : info.onPlayer ? '#ff4a4a' : big ? '#ffd34d' : '#ffffff';
    g.fillText(text, 64, 34);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 10;
    const scale = (info.quiet ? 0.6 : big ? 1.25 : resisted ? 0.8 : 0.95) * 1.4;
    const x = b.view.position.x + (Math.random() - 0.5) * 0.6;
    const z = b.view.position.z + (Math.random() - 0.5) * 0.3;
    const y0 = b.view.position.y + 2;
    sprite.position.set(x, y0, z);
    this.scene.add(sprite);
    this.add(
      0.7,
      (t) => {
        // pops big, settles, then drifts up and fades
        const pop = t < 0.15 ? 1.4 - (t / 0.15) * 0.4 : 1;
        sprite.scale.set(scale * pop, scale * pop * 0.5, 1);
        sprite.position.y = y0 + 1.1 * (1 - (1 - t) * (1 - t));
        mat.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      },
      () => {
        this.scene.remove(sprite);
        tex.dispose();
        mat.dispose();
      },
    );
  }

  /**
   * Fading ghost copies of the body left along a move of `duration` seconds (a dash): one every
   * `spacing` metres actually travelled, at most `max`. Spaced by distance (interpolated along the path),
   * so a long frame doesn't pile them up. Look in data/tuning/afterimage.json.
   */
  private ghosts(b: Bound, duration: number, color?: string): void {
    const t = this.afterimage?.();
    if (!t) return;
    const tint = new THREE.Color(color ?? t.color);
    const last = b.view.position.clone();
    const at = new THREE.Vector3();
    let dropped = 0;
    let carry = 0; // metres since the last ghost
    this.add(
      duration,
      () => {
        const dx = b.view.position.x - last.x;
        const dz = b.view.position.z - last.z;
        const len = Math.hypot(dx, dz);
        let d = t.spacing - carry; // distance along this step to the next ghost
        while (dropped < t.max && d <= len) {
          const f = len > 0 ? d / len : 0;
          at.set(last.x + dx * f, b.view.position.y, last.z + dz * f);
          this.dropGhost(b, at, tint, t, len > 0 ? Math.atan2(dx, dz) : b.view.rotation.y);
          dropped++;
          d += t.spacing;
        }
        carry = len - (d - t.spacing);
        last.copy(b.view.position);
      },
      () => {},
    );
  }

  private dropGhost(b: Bound, at: THREE.Vector3, tint: THREE.Color, t: AfterimageTuning, yaw: number): void {
    const m = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: t.opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    if (t.body && this.dropBodyGhost(b, at, m, t, yaw)) return;
    const ghost = new THREE.Mesh(GHOST, m);
    ghost.position.set(at.x, at.y + b.mid, at.z);
    const s0 = b.mid * t.scale;
    ghost.scale.setScalar(s0);
    this.scene.add(ghost);
    this.add(
      t.life,
      (k) => {
        m.opacity = t.opacity * (1 - k);
        ghost.scale.setScalar(s0 * (1 - t.shrink * k));
      },
      () => {
        this.scene.remove(ghost);
        m.dispose();
      },
    );
  }

  /**
   * A thin additive smear on the floor along the path actually travelled: pinned where the move
   * started, it stretches to the body for `duration`, then fades. Follows the real motion, not the facing.
   */
  /**
   * A copy of the body frozen where the dash passed, flat in the ghost colour and stretched along the travel, fading as it lingers.
   * Skinned bodies can't be copied this way (they would draw at the live pose): false means "draw the ball instead".
   */
  private dropBodyGhost(b: Bound, at: THREE.Vector3, m: THREE.MeshBasicMaterial, t: AfterimageTuning, yaw: number): boolean {
    let skinned = false;
    b.view.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) skinned = true;
    });
    if (skinned) return false;
    const copy = b.view.clone(true);
    copy.position.set(0, 0, 0);
    copy.rotation.y = b.view.rotation.y - yaw; // inside the stretched frame, so the nose still points where the body did
    copy.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = m;
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    const frame = new THREE.Group();
    frame.position.set(at.x, at.y, at.z);
    frame.rotation.y = yaw;
    const stretch = t.stretch ?? 1.6;
    frame.scale.set(1, 1, stretch);
    frame.add(copy);
    this.scene.add(frame);
    this.add(
      t.life,
      (k) => {
        m.opacity = t.opacity * (1 - k) * (1 - k);
        frame.scale.set(1 - t.shrink * k, 1 - t.shrink * k, stretch * (1 + 0.5 * k));
      },
      () => {
        this.scene.remove(frame);
        m.dispose();
      },
    );
    return true;
  }

  /**
   * The dash: dust kicked up where it starts, a speed ribbon along the line it travels (the `dash` look in smear.json), stretched
   * ghosts of the body left behind, and a puff and ring where it ends. The direction is read from the body's first real step,
   * so it needs no facing at the moment the skill starts.
   */
  private dash(b: Bound, duration: number, color?: string, length = 3.6): void {
    const from = b.view.position.clone();
    let yaw: number | null = null;
    this.ghosts(b, duration, color);
    this.add(
      duration,
      () => {
        if (yaw !== null) return;
        const dx = b.view.position.x - from.x;
        const dz = b.view.position.z - from.z;
        if (Math.hypot(dx, dz) < 0.15) return;
        yaw = Math.atan2(dx, dz);
        this.particles?.emit('dash_start', { x: from.x, y: from.y, z: from.z }, { dir: { x: -dx, z: -dz }, color });
        this.ribbon?.('dash', from, length, yaw, color);
      },
      () => {
        const end = b.view.position;
        const dx = end.x - from.x;
        const dz = end.z - from.z;
        if (Math.hypot(dx, dz) < 0.15) return;
        this.particles?.emit('dash_end', { x: end.x, y: end.y, z: end.z }, { dir: { x: dx, z: dz }, color });
      },
    );
  }

  private streak(b: Bound, duration: number, color?: string): void {
    const mat = new THREE.MeshBasicMaterial({ color: color ?? '#bfefff', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const m = new THREE.Mesh(STREAK, mat);
    m.rotation.x = -Math.PI / 2; // flat: the plane's long axis (local Y) lies along the holder's Z
    const holder = new THREE.Group();
    holder.add(m);
    holder.visible = false; // until the body has moved
    this.scene.add(holder);
    const from = b.view.position.clone();
    const to = new THREE.Vector3();
    const width = 0.7;
    const fade = 0.2;
    let len = 0;
    let lastTrail = from.clone();
    this.particles?.emit('dash', { x: from.x, y: from.y, z: from.z });
    this.add(
      duration + fade,
      (t) => {
        const age = t * (duration + fade);
        if (age <= duration) {
          to.copy(b.view.position);
          const dx = to.x - from.x;
          const dz = to.z - from.z;
          len = Math.hypot(dx, dz);
          // wisps shed behind the body every ~0.35 m it travels, flying back the way it came
          const sx = to.x - lastTrail.x;
          const sz = to.z - lastTrail.z;
          if (Math.hypot(sx, sz) > 0.35) {
            this.particles?.emit('dash_trail', { x: to.x, y: to.y, z: to.z }, { dir: { x: -sx, z: -sz } });
            lastTrail = to.clone();
          }
          if (len > 0.05) {
            holder.visible = true;
            holder.position.set((from.x + to.x) / 2, from.y + 0.15, (from.z + to.z) / 2);
            holder.rotation.y = Math.atan2(dx, dz);
          }
        }
        const k = age <= duration ? 0 : (age - duration) / fade;
        m.scale.set(width * (1 - 0.7 * k), Math.max(0.01, len), 1);
        mat.opacity = 0.8 * (1 - k);
      },
      () => {
        this.scene.remove(holder);
        mat.dispose();
      },
    );
  }

  /**
   * Danger zone on the floor for a wind-up, in the attack's own shape (arc, circle, ring or rect; see TelegraphMark and
   * data/tuning/telegraph.json). Follows the body's turn, flashes white when the strike lands, vanishes if the action is cut.
   */
  private telegraph(b: Bound, ch: Character, info: FxInfo): void {
    const duration = info.duration ?? 0.6;
    const base = this.telegraphLook?.();
    // the player's own wind-up stays a quiet outline: the slam ring that follows is the look
    const own = base?.own && ch.find(HealthComponent)?.team === 'player' ? base.own : undefined;
    const look = base && own ? { ...base, zone: { ...base.zone, opacity: base.zone.opacity * own.fill }, fill: { ...base.fill, from: base.fill.from * own.fill, to: base.fill.to * own.fill }, land: { ...base.land, opacity: base.land.opacity * own.land }, edge: { ...base.edge, width: base.edge.width * (own.width ?? 1), min: base.edge.min * (own.edge ?? 1), max: base.edge.max * (own.edge ?? 1) } } : base;
    const ac = ch.find(ActionController);
    const action = ac?.current ?? null;
    const mark = { ch, live: true };
    this.telegraphs.add(mark);
    if (!look) {
      this.add(duration, () => {
        if (ac && ac.current !== action) mark.live = false;
      }, () => this.telegraphs.delete(mark));
      return;
    }
    const tele = new TelegraphMark(telegraphShape(info), look, info.color ?? '#ff3030');
    const holder = tele.holder;
    this.scene.add(holder);
    const follow = () => {
      holder.position.set(b.view.position.x, b.view.position.y + 0.06, b.view.position.z);
      holder.rotation.y = b.view.rotation.y;
    };
    follow();
    this.add(
      duration,
      (t, dt) => {
        if (ac && ac.current !== action) {
          holder.visible = false;
          mark.live = false;
        }
        follow();
        tele.update(t, dt);
      },
      () => {
        this.telegraphs.delete(mark);
        if (!mark.live || (own && own.land <= 0)) return tele.dispose();
        // the wind-up ran out: the strike is landing, flash the whole zone
        tele.strike();
        this.add(
          look.land.time,
          (k) => {
            follow();
            tele.flash(k);
          },
          () => tele.dispose(),
        );
      },
    );
  }

  /**
   * A white ring spreading over the floor, a hot disc at the centre and a brief point light at the death
   * spot, all sized by the body (data/tuning/killpop.json). Sits on top of the gibs.
   */
  private killFlash(b: Bound): void {
    const t = this.killPop?.();
    if (!t) return;
    const p = b.view.position;
    const size = Math.max(0.4, b.mid);
    // the white ring spreading over the floor (sprite flash and burst come with the `kill` recipe)
    this.particles?.emit('shockwave', { x: p.x, y: p.y, z: p.z }, { scale: t.ring.radiusPerSize * size, color: t.ring.color });
    const g = this.glow;
    if (g) {
      g.light.color.set(t.light.color);
      g.light.distance = t.light.distance * Math.max(1, size);
      g.light.position.set(p.x, p.y + t.light.height, p.z);
      g.peak = t.light.intensity * Math.max(1, size);
      g.time = t.light.time;
      g.age = 0;
      g.light.intensity = g.peak;
    }
  }

  /**
   * The kill: chunks of the body (its own materials' colours) burst out along the killing blow,
   * bounce and roll, then shrink away; goo droplets in the body colour arc out and leave stains
   * where they land, around a big splat under the body. Stains fade after a few seconds.
   */
  private gibs(b: Bound, color?: string): void {
    const goo = color ? new THREE.Color(color) : b.color.clone();
    const r = Math.max(0.4, b.mid);
    const p = b.view.position;
    const floor = p.y;
    const dir = b.lastDir ?? { x: 0, z: 0 };
    const base = Math.atan2(dir.x, dir.z);
    const aimed = !!b.lastDir;
    // Where to throw: mostly along the hit (±70°) when there was one, all round otherwise.
    const throwAngle = () => (aimed && Math.random() < 0.75 ? base + (Math.random() - 0.5) * 2.4 : Math.random() * Math.PI * 2);

    // Big splat under the body: a cluster of overlapping discs.
    const dark = goo.clone().multiplyScalar(0.62); // darker than the living germ, so a splat never reads as one
    this.stain(p.x, p.z, floor, r * 1.5, dark, 0);
    for (let i = 0; i < 5; i++) {
      const a = throwAngle();
      const d = r * (0.6 + Math.random() * 1.4);
      this.stain(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d, floor, r * (0.35 + Math.random() * 0.5), dark, 0.03 + Math.random() * 0.05);
    }

    // Chunks of the body: low-poly bits, the body colour plus any other part colours (the nucleus). A GLB body names its colour in `view.userData.color` (its materials are textured, so white).
    const colors = b.view.userData.color ? [b.color] : [b.color, ...b.mats.slice(1).map((m) => m.color)];
    const nChunks = 6 + Math.floor(r * 3);
    for (let i = 0; i < nChunks; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: i === 0 && colors.length > 1 ? colors[1]! : colors[0]!, roughness: 0.35, flatShading: true });
      const m = new THREE.Mesh(CHUNK, mat);
      const size = r * (0.18 + Math.random() * 0.22);
      m.scale.set(size * (0.8 + Math.random() * 0.5), size * (0.6 + Math.random() * 0.4), size * (0.8 + Math.random() * 0.5));
      const s0 = m.scale.clone();
      m.position.set(p.x, floor + r, p.z);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(m);
      const a = throwAngle();
      const speed = 4 + Math.random() * 6;
      let vx = Math.sin(a) * speed;
      let vz = Math.cos(a) * speed;
      let vy = 4 + Math.random() * 5;
      const spin = new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      const life = 1.6 + Math.random() * 0.8;
      let trail = 0;
      this.add(
        life,
        (t, dt) => {
          vy -= 24 * dt;
          m.position.x += vx * dt;
          m.position.z += vz * dt;
          m.position.y += vy * dt;
          const rest = floor + size * 0.6;
          if (m.position.y < rest) {
            m.position.y = rest;
            if (vy < -2) {
              // bounce, and leave a smear where it hit
              vy = -vy * 0.35;
              if (trail++ < 2) this.stain(m.position.x, m.position.z, floor, size * 1.2, dark, 0);
            } else vy = 0;
            vx *= 0.6;
            vz *= 0.6;
            spin.multiplyScalar(0.6);
          }
          m.rotation.x += spin.x * dt;
          m.rotation.y += spin.y * dt;
          m.rotation.z += spin.z * dt;
          const k = t < 0.75 ? 1 : Math.max(0.001, 1 - (t - 0.75) / 0.25);
          m.scale.copy(s0).multiplyScalar(k);
        },
        () => {
          this.scene.remove(m);
          mat.dispose();
        },
      );
    }

    // Splat, goo drops, puffs and stars in the body colour (recipe `kill`), thrown along the killing blow.
    this.particles?.emit('kill', { x: p.x, y: floor, z: p.z }, { dir: aimed ? dir : undefined, color: '#' + goo.getHexString(), scale: Math.max(0.8, r / 0.55) });
  }

  /** A goo spill on the floor that splats in over `delay`, stays, then fades: real liquid (spreading, wobbling edge, glossy) when the liquid look is there, else a flat disc. */
  private stain(x: number, z: number, floor: number, radius: number, color: THREE.Color, delay: number): void {
    while (this.stains.length >= (this.liquid ? MAX_LIQUID_STAINS : MAX_STAINS)) {
      const old = this.stains.shift()!;
      old.gone = true;
      this.scene.remove(old.m);
      old.mat.dispose();
    }
    const tuning = this.liquid?.();
    const pool = tuning ? new LiquidPool(liquidLook(tuning, 'spill'), color.clone().multiplyScalar(1.3), radius) : undefined;
    const mat = pool ? (pool.mesh.material as THREE.Material) : new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = pool ? pool.mesh : new THREE.Mesh(STAIN, mat);
    if (!pool) {
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = Math.random() * Math.PI * 2;
      m.scale.setScalar(0.001);
      m.renderOrder = 1;
    } else m.rotation.z = Math.random() * Math.PI * 2;
    const squish = 0.7 + Math.random() * 0.5;
    m.position.set(x, floor + 0.02 + this.stains.length * 0.0002, z);
    this.scene.add(m);
    const entry = { m, mat, gone: false, ...(pool ? { pool } : {}) };
    this.stains.push(entry);
    const life = delay + STAIN_LIFE;
    this.add(
      life,
      (t) => {
        if (entry.gone) return;
        const age = t * life;
        if (pool) {
          // the liquid's own spread and fade, started at `delay`; squashed a little so spills aren't all round
          if (age < delay) return void (pool.mesh.visible = false);
          pool.mesh.visible = true;
          pool.update(age - delay, life - age, this.clock);
          pool.mesh.scale.set(radius, radius * squish, 1);
          return;
        }
        const grow = Math.min(1, Math.max(0, (age - delay) / 0.08));
        const pop = grow < 1 ? grow * 1.15 : 1;
        m.scale.set(radius * pop, radius * pop * squish, 1);
        (mat as THREE.MeshBasicMaterial).opacity = age < life - 1 ? 0.9 : 0.9 * (life - age);
      },
      () => {
        if (entry.gone) return;
        entry.gone = true;
        this.stains.splice(this.stains.indexOf(entry), 1);
        this.scene.remove(m);
        mat.dispose();
      },
    );
  }

  /** Dust puffing outward from the feet (recipe `dust`). */
  private dust(b: Bound): void {
    const p = b.view.position;
    this.particles?.emit('dust', { x: p.x, y: p.y, z: p.z });
  }

  /** The DNA pickup: orb flash, ring, stars and bubbles on the cell (recipe `pickup`). */
  pickup(at: { x: number; y: number; z: number }): void {
    this.particles?.emit('pickup', at);
  }
}
