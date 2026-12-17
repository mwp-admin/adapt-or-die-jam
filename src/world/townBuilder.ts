import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
} from 'three';
import layout from '../scenes/town.layout.json';

const m = (color: string, emissive?: string, k = 0): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, ...(emissive ? { emissive, emissiveIntensity: k } : {}) });

/** Ground slab with rounded corners, plaza disc + ring, paths. Everything flat and cheap. */
export function buildGround(): Group {
  const g = new Group();
  const { ground, plaza } = layout;
  const hx = ground.halfX;
  const hz = ground.halfZ;
  const r = ground.cornerRadius;
  const s = new Shape();
  s.moveTo(-hx + r, -hz);
  s.lineTo(hx - r, -hz);
  s.quadraticCurveTo(hx, -hz, hx, -hz + r);
  s.lineTo(hx, hz - r);
  s.quadraticCurveTo(hx, hz, hx - r, hz);
  s.lineTo(-hx + r, hz);
  s.quadraticCurveTo(-hx, hz, -hx, hz - r);
  s.lineTo(-hx, -hz + r);
  s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
  const slab = new Mesh(new ShapeGeometry(s, 8), m(ground.color));
  slab.rotation.x = -Math.PI / 2; // shape y -> world -z, symmetric so harmless
  g.add(slab);

  const ring = new Mesh(new CylinderGeometry(plaza.radius + 0.5, plaza.radius + 0.5, 0.06, 48), m(plaza.ring));
  ring.position.set(plaza.x, 0.03, plaza.z);
  g.add(ring);
  const disc = new Mesh(new CylinderGeometry(plaza.radius, plaza.radius, 0.1, 48), m(plaza.color));
  disc.position.set(plaza.x, 0.06, plaza.z);
  g.add(disc);

  // Paths run from the plaza edge to each door, drawn as flat boxes along the segment.
  for (const p of layout.paths) {
    const [a, b] = p.points as [[number, number], [number, number]];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) + 1;
    const seg = new Mesh(new BoxGeometry(len, 0.05, p.width), m(plaza.ring));
    seg.position.set((a[0] + b[0]) / 2, 0.04, (a[1] + b[1]) / 2);
    seg.rotation.y = -Math.atan2(dz, dx);
    g.add(seg);
  }
  return g;
}

/** The ruined edge: broken wall segments and rocks (colliders come from townModel). */
export function buildRubble(): Group {
  const g = new Group();
  const mat = m(layout.levels.ruinedColor);
  for (const r of layout.rubble) {
    if (r.kind === 'rock') {
      const rad = r.r ?? 0.7;
      const rock = new Mesh(new IcosahedronGeometry(rad, 0), mat);
      rock.position.set(r.x, rad * 0.6, r.z);
      g.add(rock);
    } else {
      const wall = new Mesh(new BoxGeometry(r.w ?? 1, r.h ?? 1, r.d ?? 1), mat);
      wall.position.set(r.x, (r.h ?? 1) / 2, r.z);
      wall.rotation.y = r.rotY ?? 0;
      g.add(wall);
    }
  }
  return g;
}

/** The Bloodstream Tree: wide red base, narrower trunk, blue crown. `setLevel` lights it up. */
export class TreeVisual {
  readonly group = new Group();
  private glow = m(layout.tree.colorAlt, layout.tree.colorAlt, 0);

  constructor() {
    const { x, z, radius, height, color } = layout.tree;
    const base = new Mesh(new CylinderGeometry(radius, radius, 1.6, 28), m(color));
    base.position.set(x, 0.8, z);
    const trunk = new Mesh(new CylinderGeometry(radius * 0.5, radius * 0.7, height * 0.8, 20), m(color));
    trunk.position.set(x, 1.6 + (height * 0.8) / 2 - 0.6, z);
    const crown = new Mesh(new IcosahedronGeometry(radius * 0.7, 1), this.glow);
    crown.position.set(x, height - 0.2, z);
    this.group.add(base, trunk, crown);
    this.setLevel(1);
  }

  setLevel(n: number): void {
    this.glow.emissiveIntensity = n <= 0 ? 0 : 0.3 + 0.25 * Math.min(3, n);
  }
}

/** The dying NPC by the Tree: a pale upright cylinder (block-out). */
export function buildNpc(): Mesh {
  const { x, z, radius, color } = layout.npc;
  const npc = new Mesh(new CylinderGeometry(radius, radius, 1.5, 12), m(color));
  npc.position.set(x, 0.75, z);
  npc.name = 'npc';
  return npc;
}
