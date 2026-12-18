import * as THREE from 'three';
import type { LiquidLookDef, LiquidTuning } from '../../core/content/schema';

/** Rings and segments of the shared pool disc: enough for a smooth wobbling edge, few enough to be cheap. */
const RINGS = 10;
const SEGMENTS = 48;

/** The look of one kind of liquid: the base with the kind's overrides on top (data/tuning/liquid.json). */
export function liquidLook(tuning: LiquidTuning, kind: string): LiquidLookDef {
  return { ...tuning.base, ...(tuning.kinds[kind] ?? {}) };
}

/** A flat disc in polar rows (unit radius, lying in XY), so the vertex shader can push the edge in and out. */
let sharedDisc: THREE.BufferGeometry | null = null;
function disc(): THREE.BufferGeometry {
  if (sharedDisc) return sharedDisc;
  const pos: number[] = [0, 0, 0];
  const idx: number[] = [];
  for (let r = 1; r <= RINGS; r++) {
    for (let s = 0; s < SEGMENTS; s++) {
      const a = (s / SEGMENTS) * Math.PI * 2;
      pos.push(Math.cos(a) * (r / RINGS), Math.sin(a) * (r / RINGS), 0);
    }
  }
  const at = (r: number, s: number) => 1 + (r - 1) * SEGMENTS + (s % SEGMENTS);
  for (let s = 0; s < SEGMENTS; s++) idx.push(0, at(1, s), at(1, s + 1));
  for (let r = 1; r < RINGS; r++) {
    for (let s = 0; s < SEGMENTS; s++) idx.push(at(r, s), at(r + 1, s), at(r + 1, s + 1), at(r, s), at(r + 1, s + 1), at(r, s + 1));
  }
  sharedDisc = new THREE.BufferGeometry();
  sharedDisc.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sharedDisc.setIndex(idx);
  return sharedDisc;
}

const VERT = /* glsl */ `
uniform float uSpread;
uniform float uTime;
uniform float uWobble;
uniform float uHz;
uniform float uLobes;
uniform float uSeed;
uniform float uSquare;
uniform float uInset;
uniform float uLobeAmp;
varying vec2 vP;
varying vec2 vW;
varying vec2 vC;
varying float vS;
void main() {
  float r = length(position.xy);
  vec2 dir = r > 0.0001 ? position.xy / r : vec2(0.0);
  float a = r > 0.0001 ? atan(position.y, position.x) : 0.0;
  // lumps that travel round the edge; the edge bulges most, the middle stays put. They kick harder while it is still spreading.
  float lumps = sin(a * uLobes + uTime * uHz * 6.2832 + uSeed) + 0.6 * sin(a * (uLobes + 2.0) - uTime * uHz * 8.1 + uSeed * 2.0) + 0.35 * sin(a * (uLobes * 2.0 + 1.0) + uTime * uHz * 11.0);
  float splash = 1.0 + 2.2 * max(0.0, 1.0 - uSpread);
  float edge = r * r;
  // the outline is a lobed blob inset from the full radius (a hazard's rectangle, a zone's damage circle), so it never passes the damage area:
  // static lumps for the shape, the travelling lumps for the life in it. A hazard only leans a little toward its corners.
  float sqMax = mix(1.0, 1.0 / max(abs(dir.x), abs(dir.y)), uSquare);
  float square = mix(1.0, sqMax, 0.45);
  float fixedLumps = (sin(a * uLobes + uSeed) + 0.6 * sin(a * (uLobes + 2.0) + uSeed * 2.3) + 0.3 * sin(a * (uLobes * 2.0 - 1.0) + uSeed * 4.1)) / 1.9;
  float shape = uInset * (1.0 + uLobeAmp * edge * fixedLumps);
  float rr = r * square * shape * uSpread * (1.0 + uWobble * splash * edge * lumps / 1.95);
  rr = min(rr, r * sqMax * 0.98);
  vP = position.xy;
  vec4 world = modelMatrix * vec4(dir * rr, 0.0, 1.0);
  vW = world.xz; // the light is in the world, so every pool is lit from the same side whatever way it is turned
  vC = modelMatrix[3].xz;
  vS = 0.5 * (length(modelMatrix[0].xyz) + length(modelMatrix[1].xyz));
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
uniform float uGloss;
uniform float uRim;
uniform float uGlow;
uniform float uBubbles;
uniform float uBubbleCells;
uniform float uRimGlow;
uniform float uBody;
uniform float uSeed;
varying vec2 vP;
varying vec2 vW;
varying vec2 vC;
varying float vS;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// a gently moving height field; its slope is the wet surface's normal
float height(vec2 p) {
  return sin(p.x * 2.6 + uTime * 1.2 + uSeed) * sin(p.y * 2.3 - uTime * 0.9)
       + 0.45 * sin((p.x + p.y) * 4.2 + uTime * 1.6)
       + 0.2 * sin((p.x - p.y) * 6.0 - uTime * 2.0 + uSeed);
}

void main() {
  float r = length(vP);
  vec2 rel = (vW - vC) / vS;
  vec2 e = vec2(0.05, 0.0);
  vec3 n = normalize(vec3(-(height(rel + e.xy) - height(rel - e.xy)) * 0.22, -(height(rel + e.yx) - height(rel - e.yx)) * 0.22, 1.0));
  // x/z are the world's: the camera looks from +z, so up on the screen is -z. The light sits up and to the left.
  vec3 L = normalize(vec3(-0.45, -0.55, 0.7));
  vec3 V = normalize(vec3(0.0, 0.5, 0.85));
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(n, H), 0.0), 40.0) * uGloss * 0.7;
  float sheen = pow(1.0 - max(n.z, 0.0), 1.5) * 0.9 * uGloss; // a slope catching the sky
  // a bright body, deeper toward the middle, and a hot meniscus rim glowing at the very edge
  float depth = smoothstep(1.0, 0.0, r);
  vec3 col = mix(uColor * 0.8, uColor * 1.25, depth * 0.7 + 0.3) * uBody;
  float rim = smoothstep(1.0 - uRim, 0.97, r) * (1.0 - smoothstep(0.975, 1.0, r));
  vec3 hot = mix(uColor, vec3(1.0), 0.1) * (1.0 + uRimGlow * 0.7);
  col = mix(col, hot, clamp(rim * (0.55 + 0.3 * uRimGlow), 0.0, 1.0));
  // a window-light glint, always up and to the left: the one thing that makes a flat patch read as wet
  float glint = smoothstep(0.34, 0.0, length((rel - vec2(-0.3, -0.34)) * vec2(1.0, 1.5))) * smoothstep(1.0, 0.7, r);
  float glint2 = smoothstep(0.16, 0.0, length((rel - vec2(0.38, 0.22)) * vec2(1.0, 1.3))) * smoothstep(1.0, 0.7, r);
  col = mix(col, uColor * 1.3, uGlow * 0.5) + vec3(1.0) * (spec + sheen * 0.25 + (glint * 0.6 + glint2 * 0.35) * uGloss);
  // bubbles: rings that grow and burst in a loose grid
  if (uBubbles > 0.0) {
    vec2 g = rel * uBubbleCells;
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5;
    float h0 = hash(cell + uSeed);
    float t = fract(uTime * (0.25 + 0.3 * h0) + h0 * 7.0);
    float on = step(1.0 - uBubbles * 0.45, h0) * smoothstep(0.92, 0.72, r);
    float d = length(f - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.4);
    float ring = smoothstep(0.045, 0.0, abs(d - t * 0.36)) * (1.0 - t) * on;
    col += vec3(1.0, 1.0, 0.9) * ring * 0.9;
    col = mix(col, uColor * 1.5, smoothstep(0.16, 0.0, d - t * 0.16) * (1.0 - t) * on * 0.35);
  }
  float alpha = uOpacity * smoothstep(1.0, 0.95, r);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * One puddle of liquid on the floor: a polar disc whose edge wobbles and bulges, drawn with a wet shader (a moving height
 * field for the normal, a specular glint, a darker rim and a bright meniscus line, bubbles rising in it). Spread and fade are
 * driven from outside (`update`), so a zone's clock or a death spill's own timeline can run it. One shared geometry; the material
 * is the pool's own, as its uniforms are.
 */
export class LiquidPool {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;

  constructor(
    readonly look: LiquidLookDef,
    color: THREE.ColorRepresentation,
    readonly radius: number,
    seed = Math.random() * 100,
    /** 0 = round, 1 = filling a square (scale the mesh by half the width and depth): a hazard that must match its collision rectangle */
    square = 0,
  ) {
    const c = new THREE.Color(color);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        uColor: { value: new THREE.Vector3(c.r, c.g, c.b) },
        uTime: { value: 0 },
        uSpread: { value: 0 },
        uWobble: { value: look.wobble },
        uHz: { value: look.wobbleHz },
        uLobes: { value: look.lobes },
        uSeed: { value: seed },
        uSquare: { value: square },
        uInset: { value: look.inset },
        uLobeAmp: { value: look.lobeAmp },
        uOpacity: { value: 0 },
        uGloss: { value: look.gloss },
        uRim: { value: look.rim },
        uGlow: { value: look.glow },
        uBubbles: { value: look.bubbles },
        uBubbleCells: { value: look.bubbleCells },
        uRimGlow: { value: look.rimGlow },
        uBody: { value: look.body },
      },
    });
    this.mesh = new THREE.Mesh(disc(), this.mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.scale.setScalar(radius);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false; // the vertex shader moves the edge past the bounds
    this.update(0, 0, 0);
  }

  /**
   * `age` seconds since it landed, `remaining` seconds of life left (it fades over the last `look.fade`), `time` the running clock
   * for the wobble. Returns the spread (0..1+): a quick splat that overshoots a little and settles.
   */
  update(age: number, remaining: number, time: number): number {
    const t = Math.min(1, age / this.look.spread);
    const out = 1 - (1 - t) ** 3;
    // overshoot then settle: a half-sine bump on top of the ease-out while spreading
    const spread = Math.max(0.001, out + this.look.overshoot * Math.sin(t * Math.PI) * (1 - t));
    const u = this.mat.uniforms;
    u.uSpread!.value = spread;
    u.uTime!.value = time;
    u.uOpacity!.value = this.look.opacity * Math.min(1, remaining / this.look.fade) * Math.min(1, t * 4);
    return spread;
  }

  /** A pool that has long since spread and never fades (a room's acid hazard): just the wobble clock. */
  still(time: number): void {
    this.update(1e3, 1e3, time);
  }

  dispose(): void {
    this.mat.dispose();
  }
}
