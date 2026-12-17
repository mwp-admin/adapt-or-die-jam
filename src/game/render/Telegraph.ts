import * as THREE from 'three';
import type { TelegraphTuning } from '../../core/content/schema';

/**
 * The one shape language of every attack and zone (FX_SYSTEM.md): the same shape that hits is the shape that warns.
 * Lengths are metres, angles radians. `arc` and `rect` point along the owner's facing, `circle` and `ring` are centred on it.
 */
export type TelegraphShape =
  | { kind: 'arc'; radius: number; angle: number }
  | { kind: 'circle'; radius: number }
  | { kind: 'ring'; inner: number; outer: number }
  | { kind: 'rect'; length: number; width: number };

/** The shape fields of a `vfx: "telegraph"` effect (data) or of a lob's landing spot. */
export interface ShapeSpec {
  /** arc | circle | ring | rect. Left out, it is read from the other fields (width = rect, arc >= 360 = circle, else arc). */
  shape?: string;
  radius?: number;
  /** arc: the wedge's angle in degrees (30..145 for swings) */
  arc?: number;
  /** rect: the lane's width; its length is `length`, or `radius` when not given */
  width?: number;
  length?: number;
  /** ring: the danger band from `inner` to `outer` (`outer` falls back to `radius`) */
  inner?: number;
  outer?: number;
}

const DEFAULT_RADIUS = 2;
const DEFAULT_ARC = 90;

export function telegraphShape(s: ShapeSpec): TelegraphShape {
  const radius = s.radius ?? DEFAULT_RADIUS;
  const arc = s.arc ?? DEFAULT_ARC;
  const kind = s.shape ?? (s.width !== undefined ? 'rect' : arc >= 360 ? 'circle' : 'arc');
  switch (kind) {
    case 'circle':
      return { kind, radius };
    case 'ring': {
      const outer = s.outer ?? radius;
      return { kind, inner: Math.min(s.inner ?? outer * 0.5, outer * 0.95), outer };
    }
    case 'rect':
      return { kind, length: s.length ?? radius, width: s.width ?? 1 };
    default:
      return arc >= 360 ? { kind: 'circle', radius } : { kind: 'arc', radius, angle: THREE.MathUtils.degToRad(arc) };
  }
}

/** How far the shape reaches from its owner (for off-screen alerts and camera framing). */
export function shapeReach(s: TelegraphShape): number {
  return s.kind === 'ring' ? s.outer : s.kind === 'rect' ? s.length : s.radius;
}

/** Quads of a band between two radii all the way round, in XY (the flat rotation lays it on the floor). */
function band(pos: number[], idx: number[], r0: number, r1: number, steps = 48): void {
  for (let i = 0; i < steps; i++) {
    const a0 = (Math.PI * 2 * i) / steps;
    const a1 = (Math.PI * 2 * (i + 1)) / steps;
    const b = pos.length / 3;
    pos.push(Math.cos(a0) * r1, Math.sin(a0) * r1, 0, Math.cos(a0) * r0, Math.sin(a0) * r0, 0, Math.cos(a1) * r1, Math.sin(a1) * r1, 0, Math.cos(a1) * r0, Math.sin(a1) * r0, 0);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
}

/**
 * The outline of a wedge in unit radius, lying in XY like CircleGeometry: a band along the outer arc and, unless the
 * wedge is a full circle, a thin strip down each straight side. `width` is the band's share of the radius.
 */
function wedgeOutline(rad: number, width: number, start: number, steps = 40): THREE.BufferGeometry {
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

/** The outline of that strip: three thin quads, `edge` thick. */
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

/** Radial segments of a ring's fill: it grows outward one band at a time. */
const RING_BANDS = 24;
const RING_SEGS = 48;

/**
 * The floor warning for every germ and boss attack, one look for all shapes (data/tuning/telegraph.json): a faint
 * zone, a fill growing out of the owner (dim core, bright leading edge), a glowing outline pulsing faster toward the
 * strike, and a white flash when it lands. `update(t)` takes the wind-up progress 0..1; the owner places `holder`.
 */
export class TelegraphMark {
  readonly holder = new THREE.Group();
  private readonly fill: THREE.Mesh;
  private readonly zone: THREE.Mesh;
  private readonly edge: THREE.Mesh;
  private readonly land: THREE.Mesh;
  private readonly fillMat: THREE.MeshBasicMaterial;
  private readonly edgeMat: THREE.MeshBasicMaterial;
  private readonly landMat: THREE.MeshBasicMaterial;
  private readonly mats: THREE.Material[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly scale: number;
  private readonly ringFill: THREE.BufferGeometry | null;
  private phase = 0;

  constructor(readonly shape: TelegraphShape, private readonly look: TelegraphTuning, colour: THREE.ColorRepresentation) {
    const color = new THREE.Color(colour);
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.MeshBasicMaterial) => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      return m;
    };
    const basic = (opacity: number, vertexColors = false) => {
      const m = new THREE.MeshBasicMaterial({ color, vertexColors, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      this.mats.push(m);
      return m;
    };
    let body: THREE.BufferGeometry;
    let outline: THREE.BufferGeometry;
    let shade: (x: number, y: number) => number;
    if (shape.kind === 'rect') {
      const w = Math.min(1, shape.width / shape.length);
      this.scale = shape.length;
      body = laneGeometry(w);
      outline = laneOutline(w, look.edge.width);
      shade = (_x, y) => Math.min(1, Math.max(look.fill.core, -y)); // dim at the body end, bright at the far end
    } else if (shape.kind === 'ring') {
      this.scale = shape.outer;
      const ri = shape.inner / shape.outer;
      body = new THREE.RingGeometry(ri, 1, RING_SEGS, RING_BANDS);
      const pos: number[] = [];
      const idx: number[] = [];
      const e = Math.min(look.edge.width, (1 - ri) / 3);
      band(pos, idx, 1 - e, 1);
      band(pos, idx, ri, ri + e);
      outline = new THREE.BufferGeometry();
      outline.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      outline.setIndex(idx);
      shade = (x, y) => look.fill.core + (1 - look.fill.core) * Math.min(1, Math.max(0, (Math.hypot(x, y) - ri) / (1 - ri)));
    } else {
      const rad = shape.kind === 'circle' ? Math.PI * 2 : shape.angle;
      this.scale = shape.radius;
      // Same wedge as the swing: centred on -Y so the flat rotation lands it on the facing (+Z).
      const start = -Math.PI / 2 - rad / 2;
      body = new THREE.CircleGeometry(1, 40, start, rad);
      outline = wedgeOutline(rad, look.edge.width, start);
      shade = (x, y) => (x === 0 && y === 0 ? look.fill.core : 1); // dim centre, bright rim
    }
    const p = body.attributes.position!;
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) colors.fill(shade(p.getX(i), p.getY(i)), i * 3, i * 3 + 3);
    body.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // a ring's fill is cut off at the growing radius, so it needs a geometry of its own to set the draw range on
    this.ringFill = shape.kind === 'ring' ? body.clone() : null;
    this.geos.push(body, outline);
    if (this.ringFill) this.geos.push(this.ringFill);
    const zoneMat = basic(look.zone.opacity);
    // a dark underlay: additive red barely shows on the red floor, so the zone darkens it instead
    zoneMat.color.multiplyScalar(look.zone.shade);
    zoneMat.blending = THREE.NormalBlending;
    this.fillMat = basic(look.fill.from, true);
    this.edgeMat = basic(look.edge.max);
    this.landMat = new THREE.MeshBasicMaterial({ color: look.land.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mats.push(this.landMat);
    this.zone = mesh(body, zoneMat);
    this.fill = mesh(this.ringFill ?? body, this.fillMat);
    this.edge = mesh(outline, this.edgeMat);
    this.land = mesh(body, this.landMat);
    // order over the floor without z-fighting
    this.fill.position.y = 0.01;
    this.edge.position.y = 0.02;
    this.land.position.y = 0.03;
    for (const m of [this.zone, this.edge, this.land]) m.scale.setScalar(this.scale);
    if (shape.kind === 'ring') this.fill.scale.setScalar(this.scale);
    this.land.visible = false;
    this.holder.add(this.zone, this.fill, this.edge, this.land);
    this.update(0, 0);
  }

  /** Wind-up progress `t` 0..1: the fill grows, the outline pulses (`dt` advances its pulse). */
  update(t: number, dt: number): void {
    const { look, shape } = this;
    if (shape.kind === 'rect') this.fill.scale.set(this.scale, Math.max(0.001, this.scale * t), 1);
    else if (this.ringFill) this.ringFill.setDrawRange(0, Math.ceil(Math.min(1, t) * RING_BANDS) * RING_SEGS * 6);
    else this.fill.scale.setScalar(Math.max(0.001, this.scale * t));
    this.fillMat.opacity = look.fill.from + (look.fill.to - look.fill.from) * t;
    this.phase += 2 * Math.PI * (look.edge.hzStart + (look.edge.hzEnd - look.edge.hzStart) * t) * dt;
    this.edgeMat.opacity = look.edge.min + (look.edge.max - look.edge.min) * (0.5 + 0.5 * Math.sin(this.phase));
  }

  /** The wind-up ran out: the zone gives way to the white flash, which `flash(k)` fades (k 0..1). */
  strike(): void {
    this.zone.visible = this.fill.visible = this.edge.visible = false;
    this.land.visible = true;
    this.landMat.opacity = this.look.land.opacity;
  }

  flash(k: number): void {
    this.landMat.opacity = this.look.land.opacity * (1 - k);
  }

  dispose(): void {
    this.holder.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
