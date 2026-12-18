// What blocks the player at each building level. Pure data, no Three.js: the visuals and the town colliders both read it.
import layout from '../scenes/town.layout.json';
import type { BuildingSpec } from './townModel';
import { clampLevel } from './townModel';

const LEVELS = layout.levels;

/** Small deterministic PRNG so the rubble looks the same every visit. */
export function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A footprint the player can't walk through, in building-local metres. */
export type Solid = { kind: 'box'; x: number; z: number; hx: number; hz: number } | { kind: 'circle'; x: number; z: number; r: number };

/** Loose chunks on a ruined plot: seeded per building, so the look and the colliders agree. */
export function rubbleChunks(spec: BuildingSpec): { x: number; z: number; w: number; d: number; h: number }[] {
  const { w, d, h, id } = spec;
  const r = rng(id);
  const top = h * LEVELS.heightMul[0]!;
  const out = [];
  for (let i = 0; i < 9; i++) {
    const s = 0.5 + r() * 1.1;
    const hh = 0.3 + r() * top * 0.6;
    const cd = s * (0.6 + r() * 0.8);
    const x = (r() - 0.5) * (w - 1);
    const z = (r() - 0.5) * (d - 1);
    // quarter turns only: the footprint stays an axis-aligned box, so the collider is exactly the mesh
    out.push(r() < 0.5 ? { x, z, w: s, d: cd, h: hh } : { x, z, w: cd, d: s, h: hh });
  }
  return out;
}

/** Chunks lower than this are stepped over, so they don't block. */
export const STEP_OVER = 0.45;

/**
 * What blocks the player at a building level. Every solid is a visible mesh of the same footprint (L0: the broken walls
 * and the tall chunks; L1: the posts and the low back wall; L2/L3: the whole body), so an empty plot or a frame can be
 * walked into and nothing invisible stands in the way.
 */
export function buildingSolids(spec: BuildingSpec, level: number): Solid[] {
  const { w, d } = spec;
  const lv = clampLevel(level);
  const out: Solid[] = [];
  if (lv === 0) {
    out.push({ kind: 'box', x: -w * 0.2, z: -d / 2 + 0.3, hx: w * 0.275, hz: 0.3 });
    out.push({ kind: 'box', x: -w / 2 + 0.3, z: d * 0.15, hx: 0.3, hz: d * 0.225 });
    for (const c of rubbleChunks(spec)) if (c.h >= STEP_OVER) out.push({ kind: 'box', x: c.x, z: c.z, hx: c.w / 2, hz: c.d / 2 });
  } else if (lv === 1) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push({ kind: 'box', x: (sx * (w - 0.6)) / 2, z: (sz * (d - 0.6)) / 2, hx: 0.3, hz: 0.3 });
    out.push({ kind: 'box', x: 0, z: -d / 2 + 0.2, hx: w / 2, hz: 0.2 });
  } else if (spec.shape === 'ring') {
    out.push({ kind: 'circle', x: 0, z: 0, r: Math.min(w, d) / 2 });
  } else if (spec.shape === 'capsule') {
    const r = d / 2;
    out.push({ kind: 'box', x: 0, z: 0, hx: Math.max(0, w - d) / 2, hz: r });
    for (const sx of [-1, 1]) out.push({ kind: 'circle', x: (sx * Math.max(0, w - d)) / 2, z: 0, r });
  } else {
    out.push({ kind: 'box', x: 0, z: 0, hx: w / 2, hz: d / 2 });
  }
  return out;
}
