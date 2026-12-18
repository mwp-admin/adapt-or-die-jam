import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusKnotGeometry,
} from 'three';
import layout from '../scenes/town.layout.json';
import { rubbleChunks } from './buildingSolids';
import { type BuildingSpec, MAX_LEVEL, clampLevel } from './townModel';

const LEVELS = layout.levels;

/**
 * One building, all four looks built once; `setLevel` just toggles which stage is visible.
 * L0 rubble -> L1 frame -> L2 built -> L3 upgraded (glowing accent, beacon, props).
 * The footprint (w x d) is the same at every level, so collision never changes.
 */
export class BuildingVisual {
  readonly group = new Group();
  private stages: Group[] = [];
  private glow: MeshStandardMaterial;
  private _level = -1;

  constructor(private spec: BuildingSpec) {
    this.group.name = spec.id;
    this.group.position.set(spec.x, 0, spec.z);
    this.glow = new MeshStandardMaterial({
      color: spec.accent,
      emissive: new Color(spec.accent),
      emissiveIntensity: 0,
    });
    this.stages = [this.rubble(), this.frame(), this.built(false), this.built(true)];
    for (const s of this.stages) this.group.add(s);
    this.group.add(this.doorMarker());
    this.setLevel(0);
  }

  get level(): number {
    return this._level;
  }

  setLevel(n: number): void {
    const lv = clampLevel(n);
    this._level = lv;
    this.stages.forEach((s, i) => (s.visible = i === lv));
    this.glow.emissiveIntensity = LEVELS.accentGlow[lv] ?? 0;
    this.glow.color.set(lv === 0 ? LEVELS.ruinedColor : this.spec.accent);
  }

  // ---- stages -------------------------------------------------------------------------------------------

  /** L0: low broken walls and scattered chunks in the ruined colour. */
  private rubble(): Group {
    const { w, d, h, id } = this.spec;
    const g = new Group();
    const mat = solid(LEVELS.ruinedColor);
    // The plot itself: a darker slab so an empty lot still reads as "build here".
    g.add(box(solid(darken(layout.ground.color, 0.8)), w, 0.08, d, 0, 0.04, 0));
    const top = h * LEVELS.heightMul[0]!;
    // A broken back wall and a broken side wall, each with a gap.
    g.add(box(mat, w * 0.55, top, 0.6, -w * 0.2, top / 2, -d / 2 + 0.3));
    g.add(box(mat, 0.6, top * 0.7, d * 0.45, -w / 2 + 0.3, (top * 0.7) / 2, d * 0.15));
    for (const c of rubbleChunks(this.spec)) {
      g.add(box(mat, c.w, c.h, c.d, c.x, c.h / 2, c.z));
    }
    return g;
  }

  /** L1: floor slab, corner posts, a low back wall and top beams. No roof. */
  private frame(): Group {
    const { w, d, h, color } = this.spec;
    const g = new Group();
    const mat = solid(color);
    const hh = h * LEVELS.heightMul[1]!;
    g.add(box(solid('#7a7468'), w, 0.2, d, 0, 0.1, 0));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        g.add(box(mat, 0.6, hh, 0.6, (sx * (w - 0.6)) / 2, hh / 2, (sz * (d - 0.6)) / 2));
      }
    }
    g.add(box(mat, w, hh * 0.45, 0.4, 0, (hh * 0.45) / 2, -d / 2 + 0.2));
    g.add(box(mat, w, 0.3, 0.3, 0, hh, -d / 2 + 0.3));
    g.add(box(mat, 0.3, 0.3, d, -w / 2 + 0.3, hh, 0));
    g.add(box(mat, 0.3, 0.3, d, w / 2 - 0.3, hh, 0));
    g.add(box(this.glow, 1.2, 0.5, 0.2, 0, hh + 0.6, d / 2 - 0.3));
    return g;
  }

  /** L2 built / L3 upgraded: a closed body in the full colour, roof, glowing trim, props. */
  private built(upgraded: boolean): Group {
    const { w, d, h, color, shape } = this.spec;
    const lv = upgraded ? 3 : 2;
    const g = new Group();
    const H = h * LEVELS.heightMul[lv]!;
    const mat = solid(color);
    const trimY = H * 0.62;

    let body: Mesh;
    if (shape === 'ring') {
      const r = Math.min(w, d) / 2;
      body = new Mesh(new CylinderGeometry(r, r, H, 28), mat);
      body.position.y = H / 2;
      g.add(body);
      const pit = new Mesh(new CylinderGeometry(r * 0.7, r * 0.7, 0.1, 24), solid('#3a3a42'));
      pit.position.y = H + 0.05;
      g.add(pit);
    } else if (shape === 'capsule') {
      const r = d / 2;
      body = new Mesh(new CapsuleGeometry(r, Math.max(0, w - d), 6, 20), mat);
      body.rotation.z = Math.PI / 2;
      body.scale.set(1, 1, 1);
      // Capsule lies along x; squash the radius cross-section down to the target height.
      body.scale.x = H / d;
      body.position.y = H / 2;
      g.add(body);
    } else {
      body = box(mat, w, H, d, 0, H / 2, 0);
      g.add(body);
      g.add(box(solid(darken(color, 0.78)), w + 0.5, 0.35, d + 0.5, 0, H + 0.175, 0));
    }
    // Trim band: reads as "this building is alive" and brightens with the level.
    if (shape === 'ring') {
      const r = Math.min(w, d) / 2 + 0.08;
      const band = new Mesh(new CylinderGeometry(r, r, 0.3, 28), this.glow);
      band.position.y = trimY;
      g.add(band);
    } else if (shape === 'capsule') {
      g.add(box(this.glow, w * 0.5, 0.15, 0.5, 0, H + 0.02, 0));
    } else {
      g.add(box(this.glow, w + 0.15, 0.3, d + 0.15, 0, trimY, 0));
    }

    this.addDoor(g);
    this.addProps(g, H, upgraded);
    if (upgraded) this.addBeacon(g, H);
    return g;
  }

  private addDoor(g: Group): void {
    const { w, d, shape } = this.spec;
    const { x: dx, z: dz } = this.doorLocal();
    const slab = (sx: number, sz: number) => box(solid('#2a2430'), 0.5, 2.2, 1.8, sx, 1.1, sz);
    if (shape === 'ring' || shape === 'capsule') {
      // a curved body: the slab sits on its surface, facing out from the nearest point of the body's spine
      const r = shape === 'ring' ? Math.min(w, d) / 2 : d / 2;
      const spine = shape === 'ring' ? 0 : Math.max(-(w - d) / 2, Math.min((w - d) / 2, dx));
      const ang = Math.atan2(dz, dx - spine);
      const door = slab(spine + Math.cos(ang) * (r - 0.15), Math.sin(ang) * (r - 0.15));
      door.rotation.y = -ang;
      g.add(door);
      return;
    }
    // the slab stays on its face (never past the corner), so it adds no footprint beyond the body
    const keep = (v: number, half: number) => Math.max(-(half - 0.9), Math.min(half - 0.9, v));
    const onX = Math.abs(dx) / (w / 2) > Math.abs(dz) / (d / 2);
    const door = onX
      ? slab(Math.sign(dx) * (w / 2 - 0.15), keep(dz, d / 2))
      : box(solid('#2a2430'), 1.8, 2.2, 0.5, keep(dx, w / 2), 1.1, Math.sign(dz) * (d / 2 - 0.15));
    g.add(door);
  }

  private addProps(g: Group, H: number, upgraded: boolean): void {
    const { w, d, props } = this.spec;
    const grey = solid('#6b6f78');
    for (const p of props) {
      if (p === 'chimney') {
        g.add(box(solid('#4a4540'), 1.2, 3.5, 1.2, w / 2 - 1.5, H + 1.75, -d / 2 + 1.5));
        if (upgraded) g.add(box(this.glow, 0.9, 0.3, 0.9, w / 2 - 1.5, H + 3.65, -d / 2 + 1.5));
      } else if (p === 'helix_on_roof') {
        const m = new Mesh(new TorusKnotGeometry(0.9, 0.22, 48, 8, 2, 3), this.glow);
        m.position.set(0, H + 2, 0);
        g.add(m);
      } else if (p === 'dumbbells') {
        const bar = new Mesh(new CylinderGeometry(0.12, 0.12, 2.2, 8), grey);
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, H + 0.6, 0);
        g.add(bar);
        for (const sx of [-1.1, 1.1]) {
          const plate = new Mesh(new CylinderGeometry(0.55, 0.55, 0.3, 14), grey);
          plate.rotation.z = Math.PI / 2;
          plate.position.set(sx, H + 0.6, 0);
          g.add(plate);
        }
      } else if (p === 'pipes') {
        for (const z of [-1.2, 0, 1.2]) {
          const pipe = new Mesh(new CylinderGeometry(0.25, 0.25, 4, 10), solid('#c9c2b4'));
          pipe.rotation.z = Math.PI / 2;
          pipe.position.set(0, H + 0.5 + Math.abs(z) * 0.2, z);
          g.add(pipe);
        }
      }
    }
  }

  /** L3 only: a glowing beacon on the roof's back corner (kept at the back so it never hides the door). */
  private addBeacon(g: Group, H: number): void {
    const { w, d, shape } = this.spec;
    // the back corner of a box; round bodies have no corner out there, so it stands on the roof's back-left instead
    const bx = shape === 'box' ? -w / 2 + 1.2 : -w * 0.25;
    const bz = shape === 'box' ? -d / 2 + 1.2 : -d * 0.2;
    const pillar = new Mesh(new CylinderGeometry(0.15, 0.25, 2, 8), this.glow);
    pillar.position.set(bx, H + 1, bz);
    g.add(pillar);
    const orb = new Mesh(new SphereGeometry(0.5, 14, 10), this.glow);
    orb.position.set(bx, H + 2.3, bz);
    g.add(orb);
  }

  /** Door in building-local coordinates. */
  private doorLocal(): { x: number; z: number } {
    return { x: this.spec.door.x - this.spec.x, z: this.spec.door.z - this.spec.z };
  }

  /** A flat glowing pad at the door: the E spot, readable at every level. */
  private doorMarker(): Group {
    const g = new Group();
    const pad = new Mesh(
      new CylinderGeometry(this.spec.interactRadius * 0.45, this.spec.interactRadius * 0.45, 0.06, 20),
      this.glow,
    );
    // The door point is on the building edge; sit the pad on the plaza side of it.
    const l = this.doorLocal();
    const out = Math.abs(l.x) / (this.spec.w / 2) > Math.abs(l.z) / (this.spec.d / 2);
    pad.position.set(l.x + (out ? Math.sign(l.x) * 1.4 : 0), 0.05, l.z + (out ? 0 : Math.sign(l.z) * 1.4));
    g.add(pad);
    return g;
  }
}

export const LEVEL_COUNT = MAX_LEVEL + 1;

function solid(color: string): MeshStandardMaterial {
  return new MeshStandardMaterial({ color });
}

function box(mat: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d) as BufferGeometry, mat);
  m.position.set(x, y, z);
  return m;
}

function darken(hex: string, k: number): string {
  return `#${new Color(hex).multiplyScalar(k).getHexString()}`;
}
