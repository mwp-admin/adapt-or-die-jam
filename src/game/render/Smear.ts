import * as THREE from 'three';
import type { SmearTuning } from '../../core/content/schema';
import type { EmitOpts } from './ParticleSim';

/** rows in public/vfx/slash_ribbons.png (one ribbon texture per row, tail on the left, head on the right) */
const RIBBON_ROWS = 4;

interface Live {
  holder: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  colors: Float32Array;
  rgb: THREE.Color;
  hot: THREE.Color;
  /** seconds since the swing, and its look */
  age: number;
  look: SmearTuning['base'];
  dir: 1 | -1;
  uv: Float32Array | null;
  /** where the swing is, for the edge sparks */
  at: { x: number; y: number; z: number };
  radius: number;
  half: number;
  yaw: number;
  tint: string;
  /** the tip burst fired yet (line shapes: at the end; arcs: at both ends, `tipped` for the far one) */
  tipped: boolean;
  tippedStart: boolean;
}

/**
 * The curved smear of a swing: a band along the real hit sector (same radius and arc) whose bright head
 * sweeps across it, trailing a fading tail, then the whole thing fades. Look per `vfx` name in data/tuning/smear.json.
 * Brightness is painted into vertex colours (additive, so dark = clear); nothing is allocated per frame.
 */
export class Smear {
  private live: Live[] = [];
  private ribbons: THREE.Texture | null = null;

  /** `opts.textureUrl` is the ribbon sheet (styles with a `tex` row draw plain bands until it arrives); `opts.particles` takes the edge sparks. */
  constructor(
    private scene: THREE.Scene,
    private tuning: () => SmearTuning,
    private opts: { textureUrl?: string; texture?: THREE.Texture; particles?: { emit(recipe: string, at: { x: number; y: number; z: number }, o?: EmitOpts): void } } = {},
  ) {
    if (opts.texture) this.ribbons = opts.texture;
    else if (opts.textureUrl) {
      new THREE.TextureLoader().load(opts.textureUrl, (tex) => {
        tex.colorSpace = THREE.NoColorSpace;
        tex.anisotropy = 4;
        this.ribbons = tex;
      });
    }
  }

  /** Does data/tuning/smear.json have a look for this `vfx` name? */
  has(name: string): boolean {
    return name in this.tuning().styles;
  }

  /** `radius` is the reach (a line's length); `width` overrides a line look's band width (a `line` shape's own width). */
  spawn(name: string, at: { x: number; y: number; z: number }, radius: number, arc: number, yaw: number, color?: string, width?: number): void {
    const t = this.tuning();
    const style = t.styles[name];
    if (!style) return;
    const look = { ...t.base, ...style, ...(width !== undefined && style.shape === 'line' ? { width } : {}) };
    const { segments } = look;
    const half = THREE.MathUtils.degToRad(Math.min(arc, 360)) / 2;
    // Two vertices per step, outer then inner. s = 0 is the facing (+Z at yaw 0); +s runs toward +X.
    const pos = new Float32Array((segments + 1) * 2 * 3);
    const line = look.shape === 'line';
    for (let i = 0; i <= segments; i++) {
      if (line) {
        // a stab: the band runs straight ahead, `width` across, from the cell to the tip at `radius`
        const z = (radius * i) / segments;
        pos.set([look.width! / 2, 0, z, -look.width! / 2, 0, z], i * 6);
        continue;
      }
      const s = -half + (2 * half * i) / segments;
      const sx = Math.sin(s);
      const cz = Math.cos(s);
      const out = radius * (look.outer ?? 1);
      pos.set([sx * out, 0, cz * out], i * 6);
      pos.set([sx * radius * look.inner, 0, cz * radius * look.inner], i * 6 + 3);
    }
    const index: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const colors = new Float32Array((segments + 1) * 2 * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Textured ribbon: u runs tail to head along the arc (set every frame), v across the band; outer edge is the top of the row.
    const uv = look.tex === undefined ? null : new Float32Array((segments + 1) * 2 * 2);
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(index);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // Textured ribbons are alpha-blended, not additive: additive cyan on the pink floor adds up to pale pink. The skill's colour stays
    // saturated on the soft edge, the texture's brightest part burns to the hot colour (cyan edge, white core), and bloom does the glow.
    if (look.tex !== undefined) {
      mat.blending = THREE.NormalBlending;
      const hotU = { value: new THREE.Color(style.hot ?? '#ffffff') };
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uHot = hotU;
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uHot;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            #ifdef USE_MAP
              float kk = max(max(vColor.r, vColor.g), vColor.b);
              float lum = texture2D(map, vMapUv).r;
              vec3 edge = vColor.rgb / max(kk, 0.001);
              diffuseColor.rgb = mix(edge, uHot, smoothstep(0.8, 1.0, lum) * min(1.0, kk));
              diffuseColor.a = clamp(kk * 1.1, 0.0, 1.0) * clamp(lum * 1.8, 0.0, 1.0);
            #endif`,
          );
      };
    }
    // a whole crescent is drawn over the bodies it cuts through (a germ in reach would hide most of it otherwise)
    if (look.full) {
      mat.depthTest = false;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    if (look.band === false) mesh.visible = false;
    if (look.full) mesh.renderOrder = 3;
    const holder = new THREE.Group();
    holder.position.set(at.x, at.y + look.lift, at.z);
    holder.rotation.y = yaw;
    holder.add(mesh);
    this.scene.add(holder);
    const rgb = new THREE.Color(color ?? '#ffffff');
    const hot = new THREE.Color(style.hot ?? '#ffffff');
    const live: Live = { holder, mesh, mat, colors, rgb, hot, age: 0, look, dir: style.dir ?? 1, uv, at, radius, half, yaw, tint: color ?? '#ffffff', tipped: false, tippedStart: false };
    this.live.push(live);
    this.paint(live);
    if (look.decal && !line) this.opts.particles?.emit(look.decal, { x: at.x, y: at.y, z: at.z }, { dir: { x: Math.sin(yaw), z: Math.cos(yaw) }, color: color ?? '#ffffff', scale: radius / 2.5 });
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i]!;
      l.age += dt;
      if (l.age >= l.look.life) {
        this.scene.remove(l.holder);
        l.mesh.geometry.dispose();
        l.mat.dispose();
        this.live.splice(i, 1);
        continue;
      }
      this.paint(l);
      this.sparks(l);
    }
  }

  /** The head's edge sparks: thrown off the outer edge of the band as the head crosses the arc, flying the way the blade goes. */
  private sparks(l: Live): void {
    const { look } = l;
    if (!(look.edge || look.tip) || !this.opts.particles) return;
    const head = l.age / look.sweep;
    const c = Math.cos(l.yaw);
    const sn = Math.sin(l.yaw);
    if (look.shape === 'line') {
      // the stab: sparks off the head as it runs out, one burst at the tip when it lands
      const z = Math.min(1, head) * l.radius;
      const world = (lz: number, y: number) => ({ x: l.at.x + lz * sn, y: l.at.y + look.lift + y, z: l.at.z + lz * c });
      const fwd = { x: sn, z: c };
      if (look.edge && head <= 1) this.opts.particles.emit(look.edge, world(z, 0.5), { dir: fwd, color: l.tint, scale: Math.max(0.7, look.width! * 0.8) });
      if (look.tip && head >= 1 && !l.tipped) {
        l.tipped = true;
        this.opts.particles.emit(look.tip, world(l.radius, 0.5), { dir: fwd, color: l.tint, scale: Math.max(0.8, look.width! * 0.9) });
      }
      return;
    }
    if (look.tip && !l.tippedStart) {
      // both tips of the crescent throw a fountain of sparks the moment it is drawn, the far one when the head arrives
      l.tippedStart = true;
      this.arcTip(l, l.dir === 1 ? -l.half : l.half);
    }
    if (look.tip && head >= 1 && !l.tipped) {
      l.tipped = true;
      this.arcTip(l, l.dir === 1 ? l.half : -l.half);
    }
    if (head > 1 || !look.edge) return;
    const along = l.dir === 1 ? head : 1 - head;
    const s = -l.half + 2 * l.half * along;
    const r = l.radius * (look.outer ?? 1) * 0.92;
    const lx = Math.sin(s) * r;
    const lz = Math.cos(s) * r;
    // tangent of the sweep in the swing's own frame (d/ds of (sin s, cos s) = (cos s, -sin s)), rotated by yaw
    const tx = Math.cos(s) * l.dir;
    const tz = -Math.sin(s) * l.dir;
    this.opts.particles.emit(look.edge, { x: l.at.x + lx * c + lz * sn, y: l.at.y + look.lift + 0.5, z: l.at.z - lx * sn + lz * c }, { dir: { x: tx * c + tz * sn, z: -tx * sn + tz * c }, color: l.tint, scale: Math.max(0.7, l.radius / 2) * 0.8 });
  }

  /** a spark fountain at the arc's end at angle `s` (0 = the facing), thrown up and out along the tangent */
  private arcTip(l: Live, s: number): void {
    const c = Math.cos(l.yaw);
    const sn = Math.sin(l.yaw);
    const r = l.radius * ((l.look.inner + (l.look.outer ?? 1)) / 2);
    const lx = Math.sin(s) * r;
    const lz = Math.cos(s) * r;
    const out = Math.sign(s) || 1;
    const tx = Math.cos(s) * out;
    const tz = -Math.sin(s) * out;
    this.opts.particles?.emit(l.look.tip!, { x: l.at.x + lx * c + lz * sn, y: l.at.y + l.look.lift, z: l.at.z - lx * sn + lz * c }, { dir: { x: tx * c + tz * sn, z: -tx * sn + tz * c }, color: l.tint, scale: Math.max(0.8, l.radius / 2) });
  }

  /** Brightness at each step: 0 ahead of the head, 1 at the head, tapering to 0 `tail` behind it. The head stops at the far edge and the band fades out over the last stretch of life. */
  private paint(l: Live): void {
    const { look, colors } = l;
    const { segments } = look;
    const head = Math.min(1, l.age / look.sweep);
    const fadeFrom = Math.max(look.sweep, look.life * 0.45);
    const fade = l.age < fadeFrom ? 1 : Math.max(0, 1 - (l.age - fadeFrom) / (look.life - fadeFrom));
    if (l.uv && this.ribbons && !l.mat.map) {
      l.mat.map = this.ribbons;
      l.mat.needsUpdate = true;
    }
    // a half-texel inset keeps the bilinear filter from bleeding the neighbouring ribbon into the edge
    const row = look.tex ?? 0;
    const v0 = (RIBBON_ROWS - 1 - row) / RIBBON_ROWS + 1.5 / (RIBBON_ROWS * 128);
    const v1 = (RIBBON_ROWS - row) / RIBBON_ROWS - 1.5 / (RIBBON_ROWS * 128);
    for (let i = 0; i <= segments; i++) {
      const u = l.dir === 1 ? i / segments : 1 - i / segments;
      const behind = head - u;
      if (l.uv) {
        // `full`: the texture is laid along the whole arc by position (a crescent), not dragged behind the head
        const tu = look.full ? u : THREE.MathUtils.clamp(1 - behind / look.tail, 0, 1);
        l.uv.set([tu, v1, tu, v0], i * 4);
      }
      // `full`: the sweep only reveals the crescent (a short soft edge), then all of it is lit at once
      const lit = look.full ? THREE.MathUtils.clamp(behind / 0.08, 0, 1) : behind < 0 ? 0 : Math.max(0, 1 - behind / look.tail);
      // a textured ribbon thins out over the last tenth of the arc at both ends instead of ending in a hard cut
      const ends = l.uv && !look.full ? 0.12 + 0.88 * THREE.MathUtils.clamp(Math.min(u, 1 - u) / 0.1, 0, 1) : 1;
      const k = (look.full ? lit : lit * lit) * fade * look.peak * ends;
      // the head blends to the hot colour: a bright leading edge on a body in the skill's colour
      const h = !l.uv && behind >= 0 && behind < look.tail * 0.25 ? 1 - behind / (look.tail * 0.25) : 0;
      const r = THREE.MathUtils.lerp(l.rgb.r, l.hot.r, h);
      const g = THREE.MathUtils.lerp(l.rgb.g, l.hot.g, h);
      const b = THREE.MathUtils.lerp(l.rgb.b, l.hot.b, h);
      const o = i * 6;
      colors[o] = r * k;
      colors[o + 1] = g * k;
      colors[o + 2] = b * k;
      const kin = k * look.innerDim;
      colors[o + 3] = r * kin;
      colors[o + 4] = g * kin;
      colors[o + 5] = b * kin;
    }
    (l.mesh.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    if (l.uv) (l.mesh.geometry.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
  }
}
