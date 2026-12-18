import * as THREE from 'three';
import type { ParticlesTuning } from '../../core/content/schema';
import { ParticleSim, STRIDE, type EmitOpts } from './ParticleSim';

const VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aColor;
attribute vec4 aUv;
attribute vec4 aShape; // size, rotation, flat, stretch
attribute vec3 aVel;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vRect;
varying float vSolid;
varying float vPaint;
varying float vRot;
void main() {
  vUv = position.xy + 0.5;
  vSolid = mod(floor(aShape.z / 2.0), 2.0);
  vPaint = floor(aShape.z / 4.0);
  vColor = aColor;
  vRect = aUv;
  float size = aShape.x;
  float rot = aShape.y;
  vec2 q = position.xy;
  if (aShape.w > 0.0) {
    // stretch along the screen-space heading of the velocity
    vec4 a = viewMatrix * vec4(aPos, 1.0);
    vec4 b = viewMatrix * vec4(aPos + aVel * 0.05, 1.0);
    vec2 d = b.xy - a.xy;
    float speed = length(aVel);
    rot += atan(d.y, d.x);
    q.x *= 1.0 + aShape.w * speed;
  }
  vRot = rot;
  float c = cos(rot);
  float s = sin(rot);
  vec2 o = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * size;
  if (mod(aShape.z, 2.0) > 0.5) {
    gl_Position = projectionMatrix * viewMatrix * vec4(aPos + vec3(o.x, 0.0, o.y), 1.0);
  } else {
    vec4 vp = viewMatrix * vec4(aPos, 1.0);
    vp.xy += o;
    gl_Position = projectionMatrix * vp;
  }
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vRect;
varying float vSolid;
varying float vPaint;
varying float vRot;
void main() {
  vec4 t = texture2D(map, mix(vRect.xy, vRect.zw, vUv));
  if (vSolid > 0.5) {
    // wet goo: an opaque body with a specular glint fixed to the upper left of the screen, whatever the sprite's spin
    float a = clamp(smoothstep(0.15, 0.6, t.a) * vColor.a, 0.0, 1.0);
    vec2 q = vUv - 0.5;
    float c = cos(vRot);
    float s = sin(vRot);
    q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
    float glint = smoothstep(0.2, 0.0, length(q - vec2(-0.1, 0.12)));
    float body = 0.72 + 0.28 * smoothstep(0.3, 1.0, t.a);
    // premultiplied: alpha is coverage, so the floor shows through the fade
    gl_FragColor = vec4((vColor.rgb * body + vec3(0.9) * glint * 0.35) * a, a);
    return;
  }
  // additive: the sprite's alpha is its shape, the recipe's alpha its brightness over life (alpha 0 = adds, never covers)
  vec3 tex = vPaint > 0.5 ? t.rgb : vec3(1.0);
  gl_FragColor = vec4(vColor.rgb * tex * t.a * vColor.a, 0.0);
}`;

/** A soft round dot per cell, for when the atlas image can't load: effects stay visible instead of vanishing. */
function fallbackAtlas(grid: number): THREE.Texture {
  const px = 64;
  const c = document.createElement('canvas');
  c.width = c.height = px * grid;
  const g = c.getContext('2d')!;
  for (let i = 0; i < grid * grid; i++) {
    const cx = (i % grid) * px + px / 2;
    const cy = Math.floor(i / grid) * px + px / 2;
    const r = g.createRadialGradient(cx, cy, 0, cx, cy, px / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(cx - px / 2, cy - px / 2, px, px);
  }
  return new THREE.CanvasTexture(c);
}

/**
 * Soft additive sprites from the VFX atlas, drawn as ONE instanced draw call and driven by the recipes in
 * data/tuning/particles.json. Real time (the caller passes the frame's dt), so effects play through hitstop.
 */
export class Particles {
  readonly sim: ParticleSim;
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly attrs: Record<string, THREE.InstancedBufferAttribute> = {};
  private readonly material: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, cfg: ParticlesTuning, opts: { lowfx?: boolean; texture?: THREE.Texture } = {}) {
    this.sim = new ParticleSim(cfg, opts.lowfx ? cfg.lowfxCount : 1);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    const add = (name: string, data: Float32Array, size: number) => {
      const a = new THREE.InstancedBufferAttribute(data, size);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      this.attrs[name] = a;
    };
    add('aPos', this.sim.pos, STRIDE.pos);
    add('aColor', this.sim.color, STRIDE.color);
    add('aUv', this.sim.uv, STRIDE.uv);
    add('aShape', this.sim.shape, STRIDE.shape);
    add('aVel', this.sim.vel, STRIDE.vel);
    this.geo.instanceCount = 0;

    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: opts.texture ?? fallbackAtlas(cfg.atlas.grid) } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide, // flat sprites are wound the other way round once laid on the floor
      // premultiplied: additive sprites write alpha 0 (dst + src), solid goo writes its coverage (src + dst * (1 - a))
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false; // positions live in the buffers, not the mesh
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
    if (!opts.texture) this.loadAtlas(cfg);
  }

  /** The fallback dots show until the atlas arrives (or forever if it can't load). */
  private loadAtlas(cfg: ParticlesTuning): void {
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}${cfg.atlas.image}`, (tex) => {
      tex.colorSpace = THREE.NoColorSpace;
      tex.anisotropy = 4;
      const old = this.material.uniforms.map!.value as THREE.Texture;
      this.material.uniforms.map!.value = tex;
      old.dispose();
    });
  }

  has(recipe: string): boolean {
    return this.sim.has(recipe);
  }

  emit(recipe: string, at: { x: number; y: number; z: number }, o?: EmitOpts): void {
    this.sim.emit(recipe, at, o);
  }

  update(dt: number): void {
    this.sim.update(dt);
    const n = this.sim.count;
    this.geo.instanceCount = n;
    for (const a of Object.values(this.attrs)) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  get count(): number {
    return this.sim.count;
  }
}
