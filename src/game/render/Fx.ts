import * as THREE from 'three';
import { ActionController, type Character } from '../../core';
import type { Particles } from './Particles';
import type { AdaptTuning, AfterimageTuning, KillPopTuning, ReadabilityTuning, TelegraphTuning } from '../../core/content/schema';

export interface FxInfo {
  duration?: number;
  color?: string;
  /** telegraph: the danger zone's size, matching the attack's real hit area */
  radius?: number;
  arc?: number;
  /** telegraph: a straight lane `radius` long and `width` wide instead of a wedge (line charges) */
  width?: number;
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
}

const DISC = new THREE.CircleGeometry(0.4, 16);
const STREAK = new THREE.PlaneGeometry(1, 1);
const GHOST = new THREE.SphereGeometry(1, 20, 14);
const CHUNK = new THREE.IcosahedronGeometry(1, 0);
const STAIN = new THREE.CircleGeometry(1, 20);
/**
 * The outline of a wedge in unit radius, lying in XY like CircleGeometry: a band along the outer arc and, unless the
 * wedge is a full circle, a thin strip down each straight side. `width` is the band's share of the radius.
 */
function outlineGeometry(rad: number, width: number, start: number, steps = 40): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  };
  const at = (r: number, a: number) => [Math.cos(a) * r, Math.sin(a) * r, 0];
  for (let i = 0; i < steps; i++) {
    const a0 = start + (rad * i) / steps;
    const a1 = start + (rad * (i + 1)) / steps;
    quad(at(1, a0), at(1 - width, a0), at(1, a1), at(1 - width, a1));
  }
  if (rad < Math.PI * 2 - 1e-3) {
    for (const a of [start, start + rad]) {
      const nx = -Math.sin(a) * width * 0.5;
      const ny = Math.cos(a) * width * 0.5;
      const [x, y] = at(1, a) as [number, number];
      quad([nx, ny, 0], [-nx, -ny, 0], [x + nx, y + ny, 0], [x - nx, y - ny, 0]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/** A strip `w` wide (in units of its length) running from the body along local -Y, which the flat rotation lays on the facing. */
function laneGeometry(w: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, 1, 1, 8).translate(0, -0.5, 0);
}

/** The outline of that strip: four thin quads, `edge` thick. */
function laneOutline(w: number, edge: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const quad = (x0: number, y0: number, x1: number, y1: number) => {
    const i = pos.length / 3;
    pos.push(x0, y0, 0, x1, y0, 0, x0, y1, 0, x1, y1, 0);
    idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  };
  const e = Math.min(edge, w / 3);
  const h = w / 2;
  quad(-h, 0, -h + e, -1); // left
  quad(h - e, 0, h, -1); // right
  quad(-h, -1 + e, h, -1); // far end
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/** How long goo stains stay on the floor before fading (s). */
const STAIN_LIFE = 4;
/** Oldest stains go first past this many, so a big wave can't flood the floor. */
const MAX_STAINS = 160;
/** Hits at or above this read as big: gold number, bigger burst. */
const BIG_HIT = 25;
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
  private stains: { m: THREE.Mesh; mat: THREE.Material; gone: boolean }[] = [];

  /** the shared kill light: one PointLight for the life of the scene, so the shader's light count never changes mid-fight */
  private glow: { light: THREE.PointLight; age: number; time: number; peak: number } | null = null;

  private killPop?: () => KillPopTuning;
  private telegraphLook?: () => TelegraphTuning;
  private afterimage?: () => AfterimageTuning;
  private hitFlash?: () => ReadabilityTuning['hitFlash'];
  /** the sprite bursts (data/tuning/particles.json); without it the effects that are only sprites draw nothing */
  private particles?: Pick<Particles, 'emit'>;

  /**
   * `killPop`, `telegraph` and `afterimage` are the data for those vfx (without them the vfx draw nothing); `light` false skips
   * the kill point light (?lowfx).
   */
  constructor(
    private scene: THREE.Scene,
    opts: { killPop?: () => KillPopTuning; telegraph?: () => TelegraphTuning; afterimage?: () => AfterimageTuning; hitFlash?: () => ReadabilityTuning['hitFlash']; light?: boolean; particles?: Pick<Particles, 'emit'> } = {},
  ) {
    this.killPop = opts.killPop;
    this.telegraphLook = opts.telegraph;
    this.afterimage = opts.afterimage;
    this.hitFlash = opts.hitFlash;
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
    const big = info.amount >= BIG_HIT || (info.mul ?? 1) > 1;
    if (info.dir.x || info.dir.z) b.lastDir = { x: info.dir.x, z: info.dir.z };
    this.number(b, info);
    if (info.quiet) return;
    // white on a pale membrane is invisible, so the player flashes warm and the translucent body goes opaque for the flash
    const hf = this.hitFlash?.() ?? HIT_FLASH;
    if (info.onPlayer) this.flash(b, hf.color, hf.duration, false, hf.peak, hf.rimMul, hf.bodyTint);
    else this.flash(b, '#ffffff', 0.18, false);
    this.squashBody(b, big ? 0.32 : 0.22, 0.16);
    if (info.onPlayer) this.particles?.emit('hurt', { x: b.view.position.x, y: b.view.position.y + b.mid, z: b.view.position.z }, { dir: info.dir });
    else this.impact(b, info.dir, big);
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
  private impact(b: Bound, dir: { x: number; z: number }, big: boolean): void {
    const p = b.view.position;
    this.particles?.emit(big ? 'hit_big' : 'hit', { x: p.x, y: p.y + b.mid, z: p.z }, { dir, color: '#' + b.color.getHexString(), scale: Math.max(0.7, b.mid / 0.55) });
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
          this.dropGhost(b, at, tint, t);
          dropped++;
          d += t.spacing;
        }
        carry = len - (d - t.spacing);
        last.copy(b.view.position);
      },
      () => {},
    );
  }

  private dropGhost(b: Bound, at: THREE.Vector3, tint: THREE.Color, t: AfterimageTuning): void {
    const m = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: t.opacity, depthWrite: false, blending: THREE.AdditiveBlending });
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
   * Danger zone on the floor for a wind-up: a faint wedge (`radius`, `arc`) on the facing, a fill that grows out from
   * the body (dim core, bright leading edge) and a glowing outline whose pulse speeds up toward the strike, then a
   * white flash when it lands (data/tuning/telegraph.json). Follows the body's turn. Vanishes if the action is cut.
   */
  private telegraph(b: Bound, ch: Character, info: FxInfo): void {
    const radius = info.radius ?? 2;
    const rad = THREE.MathUtils.degToRad(Math.min(info.arc ?? 90, 360));
    const duration = info.duration ?? 0.6;
    const look = this.telegraphLook?.();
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
    const color = new THREE.Color(info.color ?? '#ff3030');
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.MeshBasicMaterial) => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      return m;
    };
    const basic = (opacity: number, vertexColors = false) =>
      new THREE.MeshBasicMaterial({ color, vertexColors, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // Same wedge as the swing: centred on -Y so the flat rotation lands it on the facing (+Z).
    const start = -Math.PI / 2 - rad / 2;
    // a lane (`width`) is a unit-length strip on -Y: the fill grows along its length only (scale y), the wedge grows both ways
    const lane = info.width !== undefined ? Math.min(1, info.width / radius) : 0;
    const wedge = lane > 0 ? laneGeometry(lane) : new THREE.CircleGeometry(1, 40, start, rad);
    // radial gradient: the centre vertex is dim, the rim is bright (a lane: dim at the body end, bright at the far end)
    const shade = new Float32Array(wedge.attributes.position!.count * 3);
    for (let i = 0; i < wedge.attributes.position!.count; i++) {
      const far = lane > 0 ? Math.min(1, Math.max(look.fill.core, -wedge.attributes.position!.getY(i))) : i === 0 ? look.fill.core : 1;
      shade.fill(far, i * 3, i * 3 + 3);
    }
    wedge.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    const edgeGeo = lane > 0 ? laneOutline(lane, look.edge.width) : outlineGeometry(rad, look.edge.width, start);
    const zoneMat = basic(look.zone.opacity);
    // a dark underlay: additive red barely shows on the red floor, so the zone darkens it instead
    zoneMat.color.multiplyScalar(look.zone.shade);
    zoneMat.blending = THREE.NormalBlending;
    const fillMat = basic(look.fill.from, true);
    const edgeMat = basic(look.edge.max);
    const landMat = new THREE.MeshBasicMaterial({ color: look.land.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const zone = mesh(wedge, zoneMat);
    const fill = mesh(wedge, fillMat);
    const edge = mesh(edgeGeo, edgeMat);
    const land = mesh(wedge, landMat);
    // order over the floor without z-fighting
    zone.position.y = 0;
    fill.position.y = 0.01;
    edge.position.y = 0.02;
    land.position.y = 0.03;
    zone.scale.setScalar(radius);
    edge.scale.setScalar(radius);
    land.scale.setScalar(radius);
    land.visible = false;
    const holder = new THREE.Group();
    holder.add(zone, fill, edge, land);
    this.scene.add(holder);
    const follow = () => {
      holder.position.set(b.view.position.x, b.view.position.y + 0.06, b.view.position.z);
      holder.rotation.y = b.view.rotation.y;
    };
    follow();
    let phase = 0;
    const dispose = () => {
      this.scene.remove(holder);
      wedge.dispose();
      edgeGeo.dispose();
      for (const m of [zoneMat, fillMat, edgeMat, landMat]) m.dispose();
    };
    this.add(
      duration,
      (t, dt) => {
        if (ac && ac.current !== action) {
          holder.visible = false;
          mark.live = false;
        }
        follow();
        if (lane > 0) fill.scale.set(radius, Math.max(0.001, radius * t), 1);
        else fill.scale.setScalar(Math.max(0.001, radius * t));
        fillMat.opacity = look.fill.from + (look.fill.to - look.fill.from) * t;
        phase += 2 * Math.PI * (look.edge.hzStart + (look.edge.hzEnd - look.edge.hzStart) * t) * dt;
        edgeMat.opacity = look.edge.min + (look.edge.max - look.edge.min) * (0.5 + 0.5 * Math.sin(phase));
      },
      () => {
        this.telegraphs.delete(mark);
        if (!mark.live) return dispose();
        // the wind-up ran out: the strike is landing, flash the whole zone
        zone.visible = fill.visible = edge.visible = false;
        land.visible = true;
        landMat.opacity = look.land.opacity;
        this.add(
          look.land.time,
          (k) => {
            follow();
            landMat.opacity = look.land.opacity * (1 - k);
          },
          dispose,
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

  /** A flat goo stain on the floor that splats in over `delay`, stays, then fades. */
  private stain(x: number, z: number, floor: number, radius: number, color: THREE.Color, delay: number): void {
    while (this.stains.length >= MAX_STAINS) {
      const old = this.stains.shift()!;
      old.gone = true;
      this.scene.remove(old.m);
      old.mat.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = new THREE.Mesh(STAIN, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.random() * Math.PI * 2;
    const squish = 0.7 + Math.random() * 0.5;
    m.position.set(x, floor + 0.02 + this.stains.length * 0.0002, z);
    m.scale.setScalar(0.001);
    m.renderOrder = 1;
    this.scene.add(m);
    const entry = { m, mat, gone: false };
    this.stains.push(entry);
    const life = delay + STAIN_LIFE;
    this.add(
      life,
      (t) => {
        if (entry.gone) return;
        const age = t * life;
        const grow = Math.min(1, Math.max(0, (age - delay) / 0.08));
        const pop = grow < 1 ? grow * 1.15 : 1;
        m.scale.set(radius * pop, radius * pop * squish, 1);
        mat.opacity = age < life - 1 ? 0.9 : 0.9 * (life - age);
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
