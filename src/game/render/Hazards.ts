import * as THREE from 'three';
import type { TelegraphTuning } from '../../core/content/schema';
import type { Lob, Zone } from '../combat/Transients';
import type { LiquidTuning } from '../../core/content/schema';
import { LiquidPool, liquidLook } from './Liquid';
import { TelegraphMark } from './Telegraph';

/** Hostile throws warn in this colour whatever the shot looks like. */
const DANGER = '#ff3030';
const FLOOR_LIFT = 0.05;
/** A lob's blob: how much it squashes and stretches (a share of its size) and how fast, unless the effect sets `wobble` / `wobbleHz`. */
const BLOB_WOBBLE = 0.16;
const BLOB_HZ = 4.5;
/** The drips clinging to a blob: how many, how big (a share of the blob), and how far down they hang. */
const DRIPS = 3;
const DRIP_SIZE = 0.34;
/** A zone grows in over this long and fades over the last FADE seconds. */
const GROW = 0.25;
const FADE = 0.8;
/** A puddle bubbles this often (s), if the particle recipe exists. */
const BUBBLE_EVERY = 0.18;
/** Particle recipes (data/tuning/particles.json) a zone falls back to when its effect names none. */
const SPLASH = 'splash';
const BUBBLES = 'puddle_tick';

/** A soft irregular puddle with a brighter rim and a few bubbles, white so the zone's colour tints it. */
export function puddleTexture(size = 256, seed = 7): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const mid = size / 2;
  const blob = (r: number, bumpiness: number) => {
    g.beginPath();
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (1 + Math.sin(a * 3 + seed) * bumpiness + Math.sin(a * 5 + seed * 2) * bumpiness * 0.6);
      const x = mid + Math.cos(a) * rr;
      const y = mid + Math.sin(a) * rr;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
  };
  const fill = g.createRadialGradient(mid, mid, 0, mid, mid, mid * 0.92);
  fill.addColorStop(0, 'rgba(255,255,255,0.55)');
  fill.addColorStop(0.75, 'rgba(255,255,255,0.7)');
  fill.addColorStop(1, 'rgba(255,255,255,0.35)');
  g.fillStyle = fill;
  blob(mid * 0.86, 0.05);
  g.fill();
  g.lineWidth = size * 0.04;
  g.strokeStyle = 'rgba(120,120,120,0.95)'; // grey, so the zone's colour tints the rim darker than the fill
  blob(mid * 0.84, 0.05);
  g.stroke();
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * mid * 0.62;
    const r = size * (0.015 + rnd() * 0.03);
    g.beginPath();
    g.arc(mid + Math.cos(a) * d, mid + Math.sin(a) * d, r, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = size * 0.008;
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Where a lob will do its work: the biggest radius among its landing effects. */
export function lobRadius(lob: Pick<Lob, 'def'>): number {
  let r = 0;
  for (const e of lob.def.onGround ?? []) if (typeof e.radius === 'number') r = Math.max(r, e.radius);
  return r || 2;
}

interface LobView {
  shot: THREE.Group;
  /** the squashing body and the drips hanging off it */
  body: THREE.Mesh;
  drips: THREE.Mesh[];
  mark: TelegraphMark;
  seed: number;
}

/** A lumpy sphere, not a perfect ball: a chunk of goo. One shared geometry, vertices pushed in and out by a few sine lumps. */
function blobGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + 0.09 * Math.sin(x * 4.1 + z * 2.3) + 0.07 * Math.sin(y * 5.3 - x * 3.1) + 0.05 * Math.sin(z * 6.7 + y * 2.9);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}
interface ZoneView {
  decal: THREE.Mesh;
  /** the liquid look (data/tuning/liquid.json), when there is one: then `decal` is its mesh; otherwise the flat puddle texture */
  pool: LiquidPool | null;
  bubbleIn: number;
  fumeIn: number;
  seen: boolean;
}

export interface HazardFx {
  emit(recipe: string, at: { x: number; y: number; z: number }, o?: { color?: string; scale?: number }): void;
}

/**
 * Draws the sim's lobs (the flying shot, and a circle on the landing spot that fills as it comes down)
 * and zones (a puddle decal) straight from `Transients.lobs` / `.zones`: one view each, made on first sight, dropped when the sim drops it.
 */
export class Hazards {
  private lobs = new Map<Lob, LobView>();
  private zones = new Map<Zone, ZoneView>();
  private readonly puddle = puddleTexture();
  private readonly blob = blobGeometry();
  private readonly quad = new THREE.PlaneGeometry(2, 2);

  constructor(
    private readonly scene: THREE.Scene,
    /** the telegraph look (data/tuning/telegraph.json) for the landing mark; the same one every germ attack uses */
    private readonly telegraph: () => TelegraphTuning,
    private readonly fx?: HazardFx,
    /** owner on the player's side? (hostile throws get the danger colour) */
    private readonly friendly: (lob: Lob) => boolean = () => false,
    /** the liquid look for zones (data/tuning/liquid.json); without it a zone is the flat textured puddle */
    private readonly liquid?: () => LiquidTuning,
  ) {}

  /** Number of live views (tests). */
  get count(): number {
    return this.lobs.size + this.zones.size;
  }

  sync(lobs: readonly Lob[], zones: readonly Zone[], dt: number, time: number): void {
    const liveL = new Set<Lob>();
    for (const l of lobs) {
      liveL.add(l);
      let v = this.lobs.get(l);
      if (!v) this.lobs.set(l, (v = this.makeLob(l)));
      this.updateLob(l, v, dt, time);
    }
    for (const [l, v] of this.lobs) if (!liveL.has(l)) (this.lobs.delete(l), this.dropLob(v));

    const liveZ = new Set<Zone>();
    for (const z of zones) {
      liveZ.add(z);
      let v = this.zones.get(z);
      if (!v) {
        this.zones.set(z, (v = this.makeZone(z)));
        this.fx?.emit(typeof z.def.vfx === 'string' ? z.def.vfx : SPLASH, { x: z.x, y: z.y + 0.1, z: z.z }, { color: z.color, scale: z.radius / 2.2 });
      }
      this.updateZone(z, v, dt, time);
    }
    for (const [z, v] of this.zones) if (!liveZ.has(z)) (this.zones.delete(z), this.dropZone(v));
  }

  private makeLob(l: Lob): LobView {
    const hostile = !this.friendly(l);
    const color = hostile ? DANGER : (l.color ?? '#ffffff');
    const base = new THREE.Color(l.color ?? '#ffffff');
    // a glossy glob: lit, with its own glow so it reads against the floor, the drips a shade lighter
    const mat = (c: THREE.Color) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0 });
    const body = new THREE.Mesh(this.blob, mat(base));
    const drips: THREE.Mesh[] = [];
    const shot = new THREE.Group();
    shot.add(body);
    for (let i = 0; i < DRIPS; i++) {
      const d = new THREE.Mesh(this.blob, mat(base.clone().lerp(new THREE.Color('#ffffff'), 0.25)));
      drips.push(d);
      shot.add(d);
    }
    shot.scale.setScalar(l.size);
    const mark = new TelegraphMark({ kind: 'circle', radius: lobRadius(l) }, this.telegraph(), color);
    mark.holder.position.set(l.to.x, l.to.y + FLOOR_LIFT + 0.02, l.to.z);
    this.scene.add(shot, mark.holder);
    return { shot, body, drips, mark, seed: (l.x * 12.9898 + l.z * 78.233) % (Math.PI * 2) };
  }

  private updateLob(l: Lob, v: LobView, dt: number, time: number): void {
    v.shot.position.set(l.x, l.y, l.z);
    if (typeof l.def.vfx === 'string') this.fx?.emit(l.def.vfx, { x: l.x, y: l.y, z: l.z }, { color: l.color });
    const p = Math.min(1, l.age / l.time);
    // jelly: squash and stretch (volume kept), stretched along the fall on the way down, with drips swinging below it
    const amp = typeof l.def.wobble === 'number' ? l.def.wobble : BLOB_WOBBLE;
    const hz = typeof l.def.wobbleHz === 'number' ? l.def.wobbleHz : BLOB_HZ;
    const w = Math.sin(time * hz * Math.PI * 2 + v.seed) * amp;
    const fall = 0.18 * Math.max(0, p - 0.5) * 2;
    const sy = 1 - w + fall;
    const sxz = 1 / Math.sqrt(Math.max(0.2, sy));
    v.body.scale.set(sxz * (1 + w * 0.5), sy, sxz * (1 - w * 0.5));
    v.drips.forEach((d, i) => {
      const a = v.seed + (i / DRIPS) * Math.PI * 2 + time * 1.3;
      const sway = Math.sin(time * hz * Math.PI * 2 + i * 2.1 + v.seed);
      d.position.set(Math.cos(a) * 0.62, -0.78 - 0.18 * (1 + sway) - 0.1 * i, Math.sin(a) * 0.62);
      const s = DRIP_SIZE * (0.8 + 0.2 * sway + 0.1 * i);
      d.scale.set(s * 0.85, s * (1.25 + 0.25 * sway), s * 0.85);
    });
    // the landing circle fills as the shot comes down, like every other telegraph
    v.mark.update(p, dt);
  }

  private dropLob(v: LobView): void {
    this.scene.remove(v.shot);
    v.mark.dispose();
    for (const m of [v.body, ...v.drips]) (m.material as THREE.Material).dispose();
  }

  private makeZone(z: Zone): ZoneView {
    const tuning = this.liquid?.();
    const seed = (z.x * 12.9898 + z.z * 78.233) % (Math.PI * 2);
    if (tuning) {
      // a real liquid: spreads out, wobbling edge, glossy, bubbling and fuming (data/tuning/liquid.json, kind named by the zone's `liquid`, default acid)
      const look = liquidLook(tuning, typeof z.def.liquid === 'string' ? z.def.liquid : 'acid');
      const pool = new LiquidPool(look, z.color ?? '#9cff3f', z.radius * 1.08, Math.abs(seed) * 16);
      pool.mesh.position.set(z.x, z.y + FLOOR_LIFT, z.z);
      this.scene.add(pool.mesh);
      return { decal: pool.mesh, pool, bubbleIn: 0, fumeIn: 0, seen: true };
    }
    const mat = new THREE.MeshBasicMaterial({ map: this.puddle, color: z.color ?? '#9cff3f', transparent: true, depthWrite: false, opacity: 0.8 });
    const decal = new THREE.Mesh(this.quad, mat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = seed; // each puddle its own shape
    decal.position.set(z.x, z.y + FLOOR_LIFT, z.z);
    decal.renderOrder = 2;
    this.scene.add(decal);
    return { decal, pool: null, bubbleIn: 0, fumeIn: 0, seen: true };
  }

  private updateZone(z: Zone, v: ZoneView, dt: number, time: number): void {
    const age = z.life - z.time;
    if (v.pool) {
      const spread = v.pool.update(age, z.time, time);
      v.decal.scale.setScalar(v.pool.radius);
      const { bubbleRecipe, fumeRecipe, fumeEvery } = v.pool.look;
      const settled = spread > 0.7 && z.time > v.pool.look.fade * 0.5;
      v.bubbleIn -= dt;
      v.fumeIn -= dt;
      if (bubbleRecipe && settled && v.bubbleIn <= 0) {
        v.bubbleIn = BUBBLE_EVERY;
        const [x, zz] = this.inside(z);
        this.fx?.emit(bubbleRecipe, { x, y: z.y + 0.08, z: zz }, { color: z.color });
      }
      if (fumeRecipe && settled && v.fumeIn <= 0) {
        v.fumeIn = fumeEvery ?? 0.3;
        const [x, zz] = this.inside(z);
        this.fx?.emit(fumeRecipe, { x, y: z.y + 0.1, z: zz }, { color: z.color, scale: Math.max(0.6, z.radius / 2.5) });
      }
      return;
    }
    const grow = 1 - (1 - Math.min(1, age / GROW)) ** 3;
    v.decal.scale.setScalar(Math.max(0.01, z.radius * 1.08 * grow));
    const fade = Math.min(1, z.time / FADE);
    (v.decal.material as THREE.MeshBasicMaterial).opacity = (0.72 + 0.1 * Math.sin(time * 3 + z.x)) * fade;
    v.bubbleIn -= dt;
    if (v.bubbleIn <= 0 && z.time > FADE * 0.5) {
      v.bubbleIn = BUBBLE_EVERY;
      const [x, zz] = this.inside(z);
      this.fx?.emit(BUBBLES, { x, y: z.y + 0.08, z: zz }, { color: z.color });
    }
  }

  /** A random spot well inside the zone (where a bubble pops or fumes rise). */
  private inside(z: Zone): [number, number] {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * z.radius * 0.8;
    return [z.x + Math.cos(a) * d, z.z + Math.sin(a) * d];
  }

  private dropZone(v: ZoneView): void {
    this.scene.remove(v.decal);
    if (v.pool) v.pool.dispose();
    else (v.decal.material as THREE.Material).dispose();
  }

  /** Drops every view (room restart). */
  clear(): void {
    for (const v of this.lobs.values()) this.dropLob(v);
    for (const v of this.zones.values()) this.dropZone(v);
    this.lobs.clear();
    this.zones.clear();
  }
}
