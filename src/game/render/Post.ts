import {
  AdditiveBlending,
  Color,
  HalfFloatType,
  MeshBasicMaterial,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Material,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface BloomConfig {
  strength: number;
  radius: number;
  /** pixels of the FX layer brighter than this glow (linear HDR) */
  threshold: number;
}

/** An object feeds the bloom when its material is additive (every FX is) or says `userData.bloom = true`. */
export function feedsBloom(o: Object3D, m: Material): boolean {
  return m.blending === AdditiveBlending || o.userData.bloom === true || m.userData.bloom === true;
}

const MIX = {
  uniforms: { baseTexture: { value: null as unknown }, bloomTexture: { value: null as unknown } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader:
    'uniform sampler2D baseTexture; uniform sampler2D bloomTexture; varying vec2 vUv; void main() { gl_FragColor = texture2D(baseTexture, vUv) + vec4(texture2D(bloomTexture, vUv).rgb, 0.0); }',
};

const BLACK = new MeshBasicMaterial({ color: 0x000000 });

/**
 * Selective HDR bloom. Pass 1 draws only the FX (additive materials; everything else is an all-black occluder) and blurs it.
 * Pass 2 draws the normal scene in half float, adds that glow, and tone maps to the canvas. Lit floor, germs and the cell
 * never bloom however bright they are; an FX does, because it is additive and burns past 1.
 * Turn `enabled` off to render straight to the canvas.
 */
export class Post {
  private readonly bloomComposer: EffectComposer;
  private readonly finalComposer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly swapped = new Map<Mesh, Material | Material[]>();
  private readonly hidden: Object3D[] = [];
  private readonly size = new Vector2();
  private readonly clear = new Color(0x000000);
  private lastW = 0;
  private lastH = 0;
  enabled = true;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: PerspectiveCamera,
    cfg: BloomConfig,
  ) {
    const size = renderer.getSize(new Vector2());
    const pr = renderer.getPixelRatio();
    const target = (msaa: number): WebGLRenderTarget => new WebGLRenderTarget(size.x * pr, size.y * pr, { type: HalfFloatType, samples: msaa });

    this.bloomComposer = new EffectComposer(renderer, target(0));
    this.bloomComposer.renderToScreen = false;
    this.bloom = new UnrealBloomPass(size, cfg.strength, cfg.radius, cfg.threshold);
    this.bloomComposer.addPass(new RenderPass(scene, camera));
    this.bloomComposer.addPass(this.bloom);

    // 4x MSAA on the main HDR target: the canvas' own antialias no longer applies once we render offscreen
    this.finalComposer = new EffectComposer(renderer, target(4));
    this.finalComposer.addPass(new RenderPass(scene, camera));
    const mix = new ShaderPass(new ShaderMaterial({ ...MIX, uniforms: { baseTexture: { value: null }, bloomTexture: { value: this.bloomComposer.renderTarget2.texture } } }), 'baseTexture');
    mix.needsSwap = true;
    this.finalComposer.addPass(mix);
    this.finalComposer.addPass(new OutputPass());
    this.setSize(size.x, size.y);
  }

  configure(cfg: BloomConfig): void {
    this.bloom.strength = cfg.strength;
    this.bloom.radius = cfg.radius;
    this.bloom.threshold = cfg.threshold;
  }

  setSize(w: number, h: number): void {
    this.lastW = w;
    this.lastH = h;
    this.bloomComposer.setSize(w, h);
    this.finalComposer.setSize(w, h);
  }

  render(dt: number): void {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    // follow the canvas: the host resizes the renderer, not us
    this.renderer.getSize(this.size);
    if (this.size.x !== this.lastW || this.size.y !== this.lastH) this.setSize(this.size.x, this.size.y);

    const { scene } = this;
    const bg = scene.background;
    const fog = scene.fog;
    this.darken(scene);
    scene.background = this.clear;
    scene.fog = null;
    this.bloomComposer.render(dt);
    scene.background = bg;
    scene.fog = fog;
    this.restore();
    this.finalComposer.render(dt);
  }

  /** Everything that isn't an FX becomes a black occluder (or is skipped when it has no depth to give). */
  private darken(root: Object3D): void {
    root.traverseVisible((o) => {
      const m = (o as { material?: Material | Material[] }).material;
      if (!m) return;
      const mats = Array.isArray(m) ? m : [m];
      if (mats.some((x) => feedsBloom(o, x))) return;
      if ((o as Mesh).isMesh) {
        const mesh = o as Mesh;
        this.swapped.set(mesh, m);
        mesh.material = BLACK;
      } else {
        this.hidden.push(o);
        o.visible = false;
      }
    });
  }

  private restore(): void {
    for (const [mesh, m] of this.swapped) mesh.material = m;
    this.swapped.clear();
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
  }

  dispose(): void {
    this.bloomComposer.dispose();
    this.finalComposer.dispose();
  }
}
