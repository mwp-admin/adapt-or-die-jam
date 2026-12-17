// A character's body from its `model` data: a body (sphere / capsule / lobed, seeded vertex noise, matte or translucent
// membrane) plus parts (nucleus, tail, cilia, tentacles, pore, bubbles, bumps, shell, pseudopod).
// A new look is a JSON entry; a new kind of part is one builder in PARTS + its name in MODEL_PARTS (schema.ts).
// Animatable nodes are named (tail, cilia_N, tentacle_N, nucleus, pore, bubble_N): an Object3D at the attach point with identity
// rotation, the mesh hanging below it, so an anim layer can set rotation.x/y/z by name and it pivots where the part is attached.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GlbDef, ModelDef } from '../../core/content/schema';
import { applyLook } from './GlbMaterial';
import { buildShell } from './Shell';

type Part = ModelDef['parts'][number];
type BodyDef = NonNullable<ModelDef['body']>;
type At = NonNullable<Part['at']>;

const Y = new THREE.Vector3(0, 1, 0);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a part builder works with. `r` is the body radius; the body's centre is at (0, r, 0). */
interface Ctx {
  r: number;
  rng: () => number;
  body: THREE.Mesh;
  def: ModelDef;
  into: THREE.Object3D;
  /** the point on the body surface (and its outward normal) in direction `dir` from the centre */
  surface(dir: THREE.Vector3): { point: THREE.Vector3; normal: THREE.Vector3 };
}
type Builder = (p: Part, ctx: Ctx) => void;

// --- body -----------------------------------------------------------------------------------------------------

/** Smooth noise in about -1..1: a few sine waves in random directions, from the rng. */
function makeNoise(rng: () => number, freq: number): (p: THREE.Vector3) => number {
  const waves = [0, 1, 2, 3].map((i) => ({
    d: new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
    f: freq * (1 + i * 0.9),
    phase: rng() * Math.PI * 2,
    a: 1 / (1 + i * 0.8),
  }));
  const total = waves.reduce((s, w) => s + w.a, 0);
  return (p) => waves.reduce((s, w) => s + w.a * Math.sin(p.dot(w.d) * w.f + w.phase), 0) / total;
}

/** Welds the seams so the normals are smooth, then pushes every vertex along its normal by the seeded noise. */
function roughen(geo: THREE.BufferGeometry, amount: number, freq: number, r: number, rng: () => number): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const welded = mergeVertices(geo, 1e-4);
  welded.computeVertexNormals();
  if (amount > 0) {
    const noise = makeNoise(rng, freq / r);
    const pos = welded.getAttribute('position');
    const nor = welded.getAttribute('normal');
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i);
      p.addScaledVector(n, noise(p) * amount * r);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    welded.computeVertexNormals();
  }
  welded.computeBoundingBox();
  return welded;
}

function bodyGeometry(body: BodyDef, r: number, rng: () => number): THREE.BufferGeometry {
  const [ax, ay, az] = body.axes ?? (body.kind === 'capsule' ? [0.62, 1, 2.4] : [1, 1, 1]);
  let geo: THREE.BufferGeometry;
  if (body.kind === 'capsule') {
    const radius = r * ax;
    geo = new THREE.CapsuleGeometry(radius, Math.max(0, r * az - 2 * radius), 8, 24);
    geo.rotateX(Math.PI / 2); // the capsule's axis is Y; the body faces +Z
  } else if (body.kind === 'lobed') {
    const n = body.lobes ?? 4;
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) {
      const centre = i === 0;
      const rad = r * (centre ? 0.78 : 0.5 + 0.18 * rng());
      const g = new THREE.SphereGeometry(rad, 20, 14);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      if (!centre) {
        const yaw = (i / (n - 1)) * Math.PI * 2 + rng() * 0.8;
        const reach = r * (0.42 + 0.12 * rng());
        g.translate(Math.sin(yaw) * reach, (rng() - 0.5) * r * 0.5, Math.cos(yaw) * reach);
      }
      parts.push(g);
    }
    geo = mergeGeometries(parts)!;
    parts.forEach((g) => g.dispose());
    geo.scale(ax, ay, az);
  } else {
    geo = new THREE.SphereGeometry(r, 28, 20);
    geo.scale(ax, ay, az);
  }
  return roughen(geo, body.noise?.amount ?? 0, body.noise?.freq ?? 2, r, rng);
}

/** A fresnel rim that glows at the silhouette (`fade`: it also thickens the alpha, for the translucent membrane). */
function addRim(mat: THREE.MeshStandardMaterial, rim: { color: string; power: number; strength: number }, fade = false): void {
  const c = new THREE.Color(rim.color);
  // a uniform, so a hit flash can turn the rim down (`userData.rimScale.value`, 1 = as authored)
  const rimScale = { value: 1 };
  mat.userData.rimScale = rimScale;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimScale = rimScale;
    shader.fragmentShader = 'uniform float rimScale;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      { float fr = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), ${rim.power.toFixed(2)});
        totalEmissiveRadiance += vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * fr * ${rim.strength.toFixed(2)} * rimScale;${fade ? '\n        diffuseColor.a = min(1.0, diffuseColor.a + fr * 0.3 * rimScale);' : ''} }`,
    );
  };
  mat.customProgramCacheKey = () => `rim ${rim.color} ${rim.power} ${rim.strength} ${fade}`;
}

/** The body material: plain, or the translucent membrane (physical sheen + clearcoat + a fresnel rim that glows at the edge). */
export function bodyMaterial(def: ModelDef, color: string): THREE.MeshStandardMaterial {
  const m = def.body?.material;
  if (m?.kind !== 'membrane') {
    const matte = new THREE.MeshStandardMaterial({ color, roughness: m?.roughness ?? 0.4, emissive: color, emissiveIntensity: 0 });
    applyLook(matte, def.look, color);
    return matte;
  }
  const opacity = m.opacity ?? 0.85;
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: m.roughness ?? 0.35,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    sheen: m.sheen ?? 1,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.6),
    clearcoat: m.clearcoat ?? 0.6,
    clearcoatRoughness: 0.3,
    emissive: color,
    emissiveIntensity: 0,
  });
  if (m.rim) addRim(mat, m.rim, true);
  return mat;
}

// --- parts ----------------------------------------------------------------------------------------------------

/** `t` > 0 moves the colour toward white, < 0 toward black */
const lighten = (color: string, t: number) => '#' + new THREE.Color(color).lerp(new THREE.Color(t < 0 ? '#000000' : '#ffffff'), Math.abs(t)).getHexString();
const solid = (color: string, roughness = 0.5) => new THREE.MeshStandardMaterial({ color, roughness });

/** Directions over the part of the body `at` names (yaw 0 is +Z, the face). */
function directions(n: number, at: At, rng: () => number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const phase = rng() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5;
    let yaw: number;
    let elev: number;
    if (at === 'front') {
      yaw = t * 2.4;
      elev = 0.25 + (i % 2) * 0.2;
    } else if (at === 'back') {
      yaw = Math.PI + t * 2.4;
      elev = 0.25 + (i % 2) * 0.2;
    } else if (at === 'top') {
      yaw = phase + i * GOLDEN;
      elev = Math.asin(1 - ((i + 0.5) / n) * 0.65);
    } else {
      // around: a golden spiral over the whole ball, so bumps spread instead of ringing the equator
      yaw = phase + i * GOLDEN;
      elev = Math.asin(1 - ((i + 0.5) / n) * 1.6);
    }
    out.push(new THREE.Vector3(Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev)));
  }
  return out;
}

/** An animatable node: at `at`, identity rotation, with the mesh in an inner group pointing along `dir` (default +Y). */
function node(ctx: Ctx, name: string, at: THREE.Vector3, mesh: THREE.Object3D | null, dir?: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.copy(at);
  if (mesh) {
    const inner = new THREE.Group();
    if (dir) inner.quaternion.setFromUnitVectors(Y, dir);
    inner.add(mesh);
    g.add(inner);
  }
  ctx.into.add(g);
  return g;
}

const baseColor = (p: Part, ctx: Ctx, t: number) => p.color ?? lighten(ctx.def.color, t);

/** Cilia and tentacles: tapered rods from the surface, `${name}_${i}`. */
function filaments(name: string, dflt: { count: number; size: number; length: number; at: At; tip: boolean }): Builder {
  return (p, ctx) => {
    const { r } = ctx;
    const count = p.count ?? dflt.count;
    const width = r * (p.size ?? dflt.size);
    const len = r * (p.length ?? dflt.length);
    const mat = solid(baseColor(p, ctx, 0.25));
    const rod = new THREE.CylinderGeometry(width * 0.35, width, len, 8);
    rod.translate(0, len / 2, 0);
    const tip = dflt.tip ? new THREE.SphereGeometry(width * 0.55, 8, 6) : null;
    tip?.translate(0, len, 0);
    const geo = tip ? mergeGeometries([rod, tip])! : rod;
    directions(count, p.at ?? dflt.at, ctx.rng).forEach((dir, i) => {
      const { point } = ctx.surface(dir);
      node(ctx, `${name}_${i}`, point.addScaledVector(dir, -width * 0.3), new THREE.Mesh(geo, mat), dir);
    });
  };
}

export const PARTS: Record<NonNullable<Part['part']>, Builder> = {
  nucleus(p, ctx) {
    // neutrophil-style: a few overlapping blobs read as one lobed nucleus
    const { r, rng } = ctx;
    const n = p.count ?? 3;
    const size = r * (p.size ?? 0.3);
    const blobs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.5;
      const g = new THREE.SphereGeometry(size * (0.85 + 0.3 * rng()), 16, 12);
      g.translate(Math.sin(a) * size * 1.15, (rng() - 0.5) * size * 0.5, Math.cos(a) * size * 1.15);
      g.deleteAttribute('uv');
      blobs.push(g);
    }
    const geo = mergeGeometries(blobs)!;
    blobs.forEach((g) => g.dispose());
    // `top` lifts it toward the skin, so the top-down camera sees it through less membrane
    const at = new THREE.Vector3(0, r * (p.at === 'top' ? 1.3 : 1), r * 0.08);
    node(ctx, 'nucleus', at, new THREE.Mesh(geo, solid(p.color ?? '#7a4fd6', 0.55)));
  },
  tail(p, ctx) {
    // a flagellum: a chain of shrinking spheres along an S-curve, hung from the back of the body
    const { r, rng } = ctx;
    const count = p.count ?? 1;
    const len = r * (p.length ?? 1.4);
    const width = r * (p.size ?? 0.14);
    const SEGS = 24;
    const back = ctx.body.geometry.boundingBox!.min.z;
    const mat = solid(baseColor(p, ctx, -0.15), 0.5);
    for (let k = 0; k < count; k++) {
      const parts: THREE.BufferGeometry[] = [];
      const wave = 0.5 + rng() * 0.5;
      for (let i = 0; i < SEGS; i++) {
        const t = i / (SEGS - 1);
        const g = new THREE.SphereGeometry(width * (1 - t * 0.7), 8, 6);
        g.deleteAttribute('uv');
        g.translate(Math.sin(t * Math.PI * 2 * wave * 1.6) * r * 0.22 * t, 0, -t * len);
        parts.push(g);
      }
      const geo = mergeGeometries(parts)!;
      parts.forEach((g) => g.dispose());
      const spread = count === 1 ? 0 : (k - (count - 1) / 2) * r * 0.3;
      node(ctx, count === 1 ? 'tail' : `tail_${k}`, new THREE.Vector3(spread, r, back + width * 0.5), new THREE.Mesh(geo, mat));
    }
  },
  cilia: filaments('cilia', { count: 12, size: 0.045, length: 0.3, at: 'around', tip: false }),
  tentacles: filaments('tentacle', { count: 4, size: 0.11, length: 0.65, at: 'front', tip: true }),
  pore(p, ctx) {
    // a mouth: a dark recess in a lighter lip, on the face (+Z), tilted up so the top-down camera sees it
    const { r } = ctx;
    const size = r * (p.size ?? 0.3);
    const dir = new THREE.Vector3(0, 0.4, 1).normalize();
    const { point, normal } = ctx.surface(dir);
    const hole = new THREE.Mesh(new THREE.SphereGeometry(size, 14, 10), solid(p.color ?? '#1a0a24', 0.9));
    hole.scale.set(1, 0.8, 0.45);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(size * 1.02, size * 0.28, 8, 20), solid(lighten(ctx.def.color, 0.35), 0.45));
    const holder = new THREE.Group();
    holder.add(hole, lip);
    holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal); // the torus's axis is +Z
    node(ctx, 'pore', point.addScaledVector(normal, -size * 0.1), holder);
  },
  bubbles(p, ctx) {
    // light bubbles floating inside a translucent sac
    const { r, rng } = ctx;
    const count = p.count ?? 8;
    const mat = new THREE.MeshStandardMaterial({ color: p.color ?? '#f4ffb0', roughness: 0.2, transparent: true, opacity: 0.75, depthWrite: false });
    for (let i = 0; i < count; i++) {
      const d = new THREE.Vector3(rng() - 0.5, (rng() - 0.5) * 0.9, rng() - 0.5).normalize().multiplyScalar(r * (0.15 + 0.5 * rng()));
      const size = r * (p.size ?? 0.13) * (0.55 + 0.9 * rng());
      node(ctx, `bubble_${i}`, d.add(new THREE.Vector3(0, r, 0)), new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), mat));
    }
  },
  bumps(p, ctx) {
    // soft blobs half sunk into the skin, in the body's own material so they blend in
    const { r } = ctx;
    const count = p.count ?? 8;
    const size = r * (p.size ?? 0.16);
    const geo = new THREE.SphereGeometry(size, 12, 8);
    const mat = p.color ? bodyMaterial(ctx.def, p.color) : (ctx.body.material as THREE.Material);
    for (const dir of directions(count, p.at ?? 'around', ctx.rng)) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(ctx.surface(dir).point).addScaledVector(dir, -size * 0.35);
      ctx.into.add(m);
    }
  },
  shell(_p, ctx) {
    ctx.into.add(buildShell(ctx.r));
  },
  pseudopod(p, ctx) {
    // a soft bulge on the face: how the player's aim reads
    const { r } = ctx;
    const size = r * (p.size ?? 0.34);
    const dir = new THREE.Vector3(0, 0.3, 1).normalize();
    const { point } = ctx.surface(dir);
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), bodyMaterial(ctx.def, p.color ?? lighten(ctx.def.color, 0.2)));
    m.scale.set(1, 0.85, 1.2);
    node(ctx, 'pseudopod', point.addScaledVector(dir, size * 0.15), m);
  },
  // --- block-out features: primitives only, one exaggerated feature per germ (plain meshes, no animatable node) ---
  eyes(p, ctx) {
    // two white balls with dark pupils on the face: how facing reads on a capsule
    const { r } = ctx;
    const size = r * (p.size ?? 0.2);
    const white = solid('#ffffff', 0.35);
    const dark = solid(p.color ?? '#14141c', 0.6);
    for (const side of [-1, 1]) {
      const dir = new THREE.Vector3(side * 0.42, 0.42, 1).normalize();
      const { point } = ctx.surface(dir);
      const eye = new THREE.Group();
      eye.add(new THREE.Mesh(new THREE.SphereGeometry(size, 12, 10), white));
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(size * 0.5, 10, 8), dark);
      pupil.position.set(0, 0, size * 0.62);
      eye.add(pupil);
      eye.position.copy(point).addScaledVector(dir, size * 0.2);
      eye.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      ctx.into.add(eye);
    }
  },
  mitts(p, ctx) {
    // a fist on each side: the hands the weapon is held in
    const { r } = ctx;
    const size = r * (p.size ?? 0.3);
    const mat = solid(p.color ?? '#8a3ff0', 0.5);
    for (const side of [-1, 1]) {
      const { point } = ctx.surface(new THREE.Vector3(side, 0.05, 0.5).normalize());
      const m = new THREE.Mesh(new THREE.SphereGeometry(size, 14, 10), mat);
      m.position.copy(point).add(new THREE.Vector3(side * size * 0.6, 0, size * 0.5));
      ctx.into.add(m);
    }
  },
  cap(p, ctx) {
    // a mushroom cap sat on top: a flat dome wider than the body (the fungus' mortar cap)
    const { r } = ctx;
    const size = r * (p.size ?? 1.1);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), solid(p.color ?? lighten(ctx.def.color, 0.15), 0.6));
    dome.scale.set(1, 0.6, 1);
    dome.material.side = THREE.DoubleSide;
    dome.position.set(0, r * 1.75, 0);
    ctx.into.add(dome);
  },
  plate(p, ctx) {
    // a giant armour plate over the face, tilted so the top-down camera sees its full face
    const { r } = ctx;
    const size = r * (p.size ?? 1.3);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(size, size, size * 0.18, 6), solid(p.color ?? lighten(ctx.def.color, -0.35), 0.7));
    m.position.set(0, r * 1.55, r * 0.45);
    m.rotation.x = 0.35;
    ctx.into.add(m);
  },
  segments(p, ctx) {
    // a chain of balls trailing behind, shrinking: a worm's body or a leech's tail
    const { r } = ctx;
    const count = p.count ?? 3;
    const size = r * (p.size ?? 0.8);
    for (let i = 0; i < count; i++) {
      const s = size * (1 - (i / count) * 0.45);
      const m = new THREE.Mesh(new THREE.SphereGeometry(s, 14, 10), solid(i % 2 ? (p.color ?? lighten(ctx.def.color, -0.2)) : ctx.def.color, 0.6));
      m.position.set(0, s, -r * 0.6 - size * 1.6 * (i + 1) * 0.75);
      ctx.into.add(m);
    }
  },
  spikes(p, ctx) {
    // cones standing out of the body: roots, thorns, a turret's spines
    const { r } = ctx;
    const count = p.count ?? 6;
    const w = r * (p.size ?? 0.2);
    const len = r * (p.length ?? 0.8);
    const geo = new THREE.ConeGeometry(w, len, 8);
    geo.translate(0, len / 2, 0);
    const mat = solid(p.color ?? lighten(ctx.def.color, -0.2), 0.6);
    for (const dir of directions(count, p.at ?? 'top', ctx.rng)) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(ctx.surface(dir).point).addScaledVector(dir, -w * 0.4);
      m.quaternion.setFromUnitVectors(Y, dir);
      ctx.into.add(m);
    }
  },
};

// --- the model ------------------------------------------------------------------------------------------------

/** Used when a character has no model data. */
export const FALLBACK_MODEL: ModelDef = { shape: 'blob', color: '#cccccc', radius: 0.5, parts: [] };

/**
 * Builds `model` into `into` (the body group: feet at its origin). The body mesh is `into`'s first child and its material is
 * the one Fx flashes and CellLook tints. `seed` makes each germ's wobble its own.
 */
export function buildModel(model: ModelDef, r: number, seed: number, into: THREE.Object3D): THREE.Mesh {
  const rng = mulberry32(seed * 7919 + 17);
  const body = new THREE.Mesh(bodyGeometry(model.body ?? { kind: 'sphere' }, r, rng), bodyMaterial(model, model.color));
  body.name = 'body';
  body.position.y = r;
  into.add(body);
  body.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const ctx: Ctx = {
    r,
    rng,
    body,
    def: model,
    into,
    surface(dir) {
      const d = dir.clone().normalize();
      ray.set(new THREE.Vector3(0, r, 0).addScaledVector(d, r * 4), d.clone().negate());
      const hit = ray.intersectObject(body, false)[0];
      if (!hit) return { point: new THREE.Vector3(0, r, 0).addScaledVector(d, r), normal: d };
      return { point: hit.point.clone(), normal: hit.face ? hit.face.normal.clone().normalize() : d };
    },
  };
  for (const p of model.parts) PARTS[p.part](p, ctx);
  return body;
}

// --- authored GLB bodies --------------------------------------------------------------------------------------

interface GlbSource {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
  size: THREE.Vector3;
  center: THREE.Vector3;
}
const glbs = new Map<string, GlbSource>();

/** Makes `file` (the `glb.file` of some character) available to `buildBody`. GlbLoader.ts fills this from the network. */
export function registerGlb(file: string, scene: THREE.Object3D, clips: THREE.AnimationClip[] = []): void {
  const box = new THREE.Box3().setFromObject(scene);
  glbs.set(file, { scene, clips, size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()) });
}
export const hasGlb = (file: string): boolean => glbs.has(file);
export const clearGlbs = (): void => glbs.clear();

/** One actor's copy of a loaded GLB: own materials (flashes and dimming change them), shared geometry (`userData.shared`: never dispose it). */
function instantiate(model: ModelDef, glb: GlbDef, src: GlbSource, r: number): THREE.Group {
  const body = new THREE.Group();
  body.name = 'body';
  body.position.y = r;
  const fit = new THREE.Group();
  const k = ((2 * r) / Math.max(src.size.x, src.size.y, src.size.z, 1e-6)) * glb.scale;
  fit.scale.setScalar(k);
  fit.rotation.y = THREE.MathUtils.degToRad(glb.yaw);
  fit.position.set(...glb.offset).multiplyScalar(r);
  // SkeletonUtils.clone rebinds skinned meshes to the copy's own bones (Object3D.clone would share the source's skeleton)
  const inner = cloneSkinned(src.scene);
  inner.position.sub(src.center);
  inner.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.userData.shared = true;
    const from = o.material as THREE.Material;
    // glTF can ask for a Physical/Basic material; Fx and CellLook flash and tint Standard ones
    const m = from instanceof THREE.MeshStandardMaterial ? from.clone() : new THREE.MeshStandardMaterial({ color: (from as THREE.MeshBasicMaterial).color, map: (from as THREE.MeshBasicMaterial).map });
    // an unlit-looking sheet reads wrong under our lights: no metal (nothing to reflect), matte-ish
    m.metalness = 0;
    if (glb.tint) m.color.multiply(new THREE.Color(glb.tint));
    m.roughness = glb.roughness ?? Math.max(m.roughness, 0.55);
    if (glb.opacity !== undefined && glb.opacity < 1) {
      m.transparent = true;
      m.opacity = glb.opacity;
      m.depthWrite = false;
    }
    // the shared look; the older `glb.rim` still sets the rim when the look doesn't
    const look = { ...model.look, ...glb.material };
    applyLook(m, glb.rim && !look.rim ? { ...look, rim: glb.rim } : look, model.color);
    o.material = m;
  });
  fit.add(inner);
  body.add(fit);
  if (src.clips.length) {
    // the clips and the node they animate, for ClipPlayer (main.ts builds it)
    body.userData.clips = src.clips;
    body.userData.clipRoot = inner;
    body.userData.clipNames = glb.clipNames;
  }
  return body;
}

/** The first Standard material under `body`: what Fx flashes, the pulse glows and CellLook tints. */
export function primaryMaterial(body: THREE.Object3D): THREE.MeshStandardMaterial {
  let found: THREE.MeshStandardMaterial | null = null;
  body.traverse((o) => {
    if (!found && o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) found = o.material;
  });
  return found ?? new THREE.MeshStandardMaterial();
}

/** Frees what `root` owns: its materials and any geometry that isn't a GLB's shared one. */
export function disposeBody(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (!o.geometry.userData.shared) o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) (m as THREE.Material).dispose();
  });
}

/**
 * The body for a character: its GLB if `model.glb` names one that has loaded, else the procedural body and parts.
 * The result is `into`'s first child; the colour the splats and gibs use comes from `model.color`, not the mesh.
 */
export function buildBody(model: ModelDef, r: number, seed: number, into: THREE.Object3D): THREE.Object3D {
  const src = model.glb && glbs.get(model.glb.file);
  if (!model.glb || !src) return buildModel(model, r, seed, into);
  const body = instantiate(model, model.glb, src, r);
  into.add(body);
  return body;
}
