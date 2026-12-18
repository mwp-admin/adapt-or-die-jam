// The Brain environment's own look: puffy folded floor with glowing grooves, a stone-block rim, two dendrite trees.
// Everything pure (field, chunking, branching) is seeded and unit-tested; the build functions only turn it into meshes.
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Vector3,
} from 'three';
import type { Box } from '../../scenes/collide';
import type { FloorFoldsDef, RimBlocksDef, TreeDef } from './schema';

/** What a tree's `at` is a fraction of: pass 1, 1 to place it in metres. */
export interface Half {
  halfX: number;
  halfZ: number;
}

/** mulberry32: small, seedable. */
function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- floor folds ----------

const smooth = (t: number): number => t * t * (3 - 2 * t);
const hash2 = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Value noise on a lattice that wraps every `period` cells, so the texture tiles. */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const at = (i: number, j: number) => hash2(((i % period) + period) % period, ((j % period) + period) % period, seed);
  const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
  const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
  return a + (b - a) * fy;
}

export interface FoldSample {
  /** 0 in a groove .. 1 on top of a lobe */
  height: number;
  /** 1 in the groove's glowing core, 0 elsewhere */
  groove: number;
  /** which glow colour a groove takes: 0 = main, 1 = alt */
  alt: number;
}

/**
 * The fold pattern at (u, v) in 0..1 (wraps). A warped Worley (cell) field: the grooves are the cell edges (F2 - F1 near
 * zero), so they form one connected network with no islands, and each cell is a puffy lobe that peaks in its middle.
 */
export function foldField(u: number, v: number, def: FoldParams): FoldSample {
  const n = def.cells;
  // warp the lookup so the cell edges wander instead of forming straight polygons
  const wu = u + (tileNoise(u, v, 6, def.seed + 5) - 0.5) * def.warp;
  const wv = v + (tileNoise(u, v, 6, def.seed + 31) - 0.5) * def.warp;
  const x = (wu - Math.floor(wu)) * n;
  const y = (wv - Math.floor(wv)) * n;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i;
      const gy = cy + j;
      const hx = ((gx % n) + n) % n;
      const hy = ((gy % n) + n) % n;
      const px = gx + 0.15 + hash2(hx, hy, def.seed) * 0.7;
      const py = gy + 0.15 + hash2(hx, hy, def.seed + 1) * 0.7;
      const d = Math.hypot(px - x, py - y);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
  }
  const edge = f2 - f1; // 0 on a groove, grows toward the lobe middle
  let height = smooth(Math.min(1, edge / 0.7));
  const cr = def.creases;
  if (cr && cr.levels > 0) {
    // contour lines of a warped noise field = wormy creases; a second noise masks them so they end in dead ends
    const cu = u + (tileNoise(u, v, 5, def.seed + 61) - 0.5) * 0.25;
    const cv = v + (tileNoise(u, v, 5, def.seed + 67) - 0.5) * 0.25;
    const f = tileNoise(cu, cv, 3, def.seed + 71) * 0.6 + tileNoise(cu, cv, 6, def.seed + 73) * 0.3 + tileNoise(cu, cv, 12, def.seed + 79) * 0.1;
    const t = f * cr.levels;
    const d = Math.min(t - Math.floor(t), Math.ceil(t) - t);
    const mask = smooth(Math.min(1, Math.max(0, (tileNoise(u, v, 7, def.seed + 83) - (1 - cr.share)) * 6)));
    const c = (1 - smooth(Math.min(1, d / cr.width))) * mask;
    height *= 1 - c * cr.depth;
  }
  const g = 1 - smooth(Math.min(1, edge / def.grooveWidth));
  const alt = tileNoise(u, v, 4, def.seed + 99) < def.altShare ? 1 : 0;
  return { height, groove: g * g, alt };
}

type FoldParams = Pick<FloorFoldsDef, 'cells' | 'warp' | 'grooveWidth' | 'seed' | 'altShare' | 'creases'>;

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Floor material: lobes as colour + bump, grooves as an emissive mask. Without a canvas (tests, node) it is a plain dark colour. */
export function foldsMaterial(def: FloorFoldsDef, halfX: number, halfZ: number): MeshStandardMaterial {
  if (typeof document === 'undefined') return new MeshStandardMaterial({ color: def.top, roughness: 0.55 });
  const size = def.resolution;
  const make = (): [HTMLCanvasElement, CanvasRenderingContext2D, ImageData] => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    return [c, ctx, ctx.createImageData(size, size)];
  };
  const [cMap, xMap, iMap] = make();
  const [cGlow, xGlow, iGlow] = make();
  const [cBump, xBump, iBump] = make();
  const top = rgb(def.top);
  const low = rgb(def.low);
  const g0 = rgb(def.groove);
  const g1 = rgb(def.grooveAlt);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = foldField(x / size, y / size, def);
      const i = (y * size + x) * 4;
      const gc = s.alt ? g1 : g0;
      for (let k = 0; k < 3; k++) {
        iMap.data[i + k] = low[k]! + (top[k]! - low[k]!) * s.height;
        iGlow.data[i + k] = gc[k]! * s.groove;
      }
      iBump.data[i] = iBump.data[i + 1] = iBump.data[i + 2] = 255 * s.height;
      iMap.data[i + 3] = iGlow.data[i + 3] = iBump.data[i + 3] = 255;
    }
  }
  xMap.putImageData(iMap, 0, 0);
  xGlow.putImageData(iGlow, 0, 0);
  xBump.putImageData(iBump, 0, 0);
  const tex = (c: HTMLCanvasElement, srgb: boolean): CanvasTexture => {
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set((halfX * 2) / def.tile, (halfZ * 2) / def.tile);
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return new MeshStandardMaterial({
    map: tex(cMap, true),
    emissive: '#ffffff',
    emissiveMap: tex(cGlow, true),
    emissiveIntensity: def.glow,
    bumpMap: tex(cBump, false),
    bumpScale: def.bump,
    roughness: 0.5,
  });
}

// ---------- stone rim ----------

/** Cut the rim wall boxes into chunky blocks. The blocks tile each wall box exactly, so the rim keeps the collider's footprint. */
export function rimChunks(walls: readonly Box[], def: RimBlocksDef): Box[] {
  const rand = rng(def.seed);
  const out: Box[] = [];
  for (const w of walls) {
    const alongX = w.hx >= w.hz;
    const len = (alongX ? w.hx : w.hz) * 2;
    const [min, max] = def.length;
    const n = Math.max(1, Math.round(len / ((min + max) / 2)));
    // random cut weights, scaled so every block stays inside [min, max] as far as the span allows
    const weights = Array.from({ length: n }, () => 0.75 + rand() * 0.5);
    const total = weights.reduce((a, b) => a + b, 0);
    let at = -len / 2;
    for (const wt of weights) {
      const l = (wt / total) * len;
      const c = at + l / 2;
      at += l;
      out.push(alongX ? { x: w.x + c, z: w.z, hx: l / 2, hz: w.hz } : { x: w.x, z: w.z + c, hx: w.hx, hz: l / 2 });
    }
  }
  return out;
}

/** One InstancedMesh of dark slate blocks; heights vary a little so the rim reads as stacked stone. */
export function buildRim(blocks: readonly Box[], height: number, def: RimBlocksDef): InstancedMesh {
  const rand = rng(def.seed + 1);
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: def.color, roughness: 0.85 }), blocks.length);
  const m = new Matrix4();
  const q = new Quaternion();
  blocks.forEach((b, i) => {
    const h = height * (1 - def.heightJitter * rand());
    m.compose(new Vector3(b.x, h / 2, b.z), q, new Vector3(b.hx * 2 * 0.985, h, b.hz * 2 * 0.985));
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = 'rim';
  // bevel highlight: a thin lighter cap on each block, same footprint as the block
  const cap = new InstancedMesh(mesh.geometry, new MeshStandardMaterial({ color: def.bevel, roughness: 0.6, emissive: def.bevel, emissiveIntensity: 0.15 }), blocks.length);
  const rand2 = rng(def.seed + 1);
  blocks.forEach((b, i) => {
    const h = height * (1 - def.heightJitter * rand2());
    m.compose(new Vector3(b.x, h - 0.04, b.z), q, new Vector3(b.hx * 2 * 0.985, 0.08, b.hz * 2 * 0.985));
    cap.setMatrixAt(i, m);
  });
  cap.instanceMatrix.needsUpdate = true;
  cap.name = 'rimCap';
  mesh.add(cap);
  return mesh;
}

// ---------- dendrite trees ----------

export interface Branch {
  from: [number, number, number];
  to: [number, number, number];
  radius: number;
}

/** A bare forking tree plus roots spreading over the floor toward the arena centre. Same def, same tree. */
export function dendrite(def: TreeDef, half: Half): Branch[] {
  const rand = rng(def.seed);
  const x = def.at[0] * half.halfX;
  const z = def.at[1] * half.halfZ;
  const out: Branch[] = [];
  const toCentre = new Vector3(-x, 0, -z).normalize();

  const grow = (p: Vector3, dir: Vector3, len: number, radius: number, depth: number): void => {
    const end = p.clone().addScaledVector(dir, len);
    out.push({ from: [p.x, p.y, p.z], to: [end.x, end.y, end.z], radius });
    if (depth <= 0) return;
    const kids = def.forks + (rand() < 0.4 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const spread = 0.65 + rand() * 0.5;
      const around = (k / kids) * Math.PI * 2 + rand();
      const d = dir.clone().add(new Vector3(Math.cos(around) * spread, 0.02 + rand() * 0.22, Math.sin(around) * spread)).normalize();
      grow(end, d, len * (0.66 + rand() * 0.12), radius * 0.6, depth - 1);
    }
  };
  const trunk = def.height * 0.34;
  grow(new Vector3(x, 0, z), new Vector3(toCentre.x * 0.15, 1, toCentre.z * 0.15).normalize(), trunk, def.height * 0.03, def.depth);

  // roots: flat glowing veins on the floor
  const rootRadius = Math.max(0.025, def.height * 0.004);
  for (let r = 0; r < def.roots; r++) {
    const a = Math.atan2(toCentre.z, toCentre.x) + (r / Math.max(1, def.roots - 1) - 0.5) * 2.2 + (rand() - 0.5) * 0.3;
    let p = new Vector3(x, 0.03, z);
    let ang = a;
    const steps = 4 + Math.floor(rand() * 4);
    for (let s = 0; s < steps; s++) {
      ang += (rand() - 0.5) * 0.7;
      const len = def.height * (0.2 - s * 0.025);
      const e = p.clone().add(new Vector3(Math.cos(ang) * len, 0, Math.sin(ang) * len));
      out.push({ from: [p.x, p.y, p.z], to: [e.x, e.y, e.z], radius: rootRadius * (1 - s * 0.15) });
      p = e;
    }
  }
  return out;
}

/** One draw call per tree: every twig is an instance of one unit cylinder. */
export function buildTree(def: TreeDef, half: Half): InstancedMesh {
  const branches = dendrite(def, half);
  const mesh = new InstancedMesh(
    new CylinderGeometry(0.62, 1, 1, 5).translate(0, 0.5, 0),
    new MeshStandardMaterial({ color: def.color, emissive: def.edge, emissiveIntensity: def.glow, roughness: 0.4 }),
    branches.length,
  );
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  branches.forEach((b, i) => {
    const a = new Vector3(...b.from);
    const d = new Vector3(...b.to).sub(a);
    const len = d.length();
    q.setFromUnitVectors(up, d.normalize());
    m.compose(a, q, new Vector3(b.radius, len, b.radius));
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = 'tree';
  return mesh;
}

/** The trees as one group. */
export function buildTrees(defs: readonly TreeDef[], half: Half): Group {
  const g = new Group();
  g.name = 'trees';
  for (const t of defs) g.add(buildTree(t, half));
  return g;
}
