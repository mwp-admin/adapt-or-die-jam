// The showcase's 3D stage: the game's camera (IsoCamera + tuning/camera.json), the game's lights and fog (tuning/scene.json),
// the tissue floor and the block-out player standing in for scale. Tabs get a Stage and put things on it.
import {
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
  Group,
  MathUtils,
} from 'three';
import cameraTuning from '../../data/tuning/camera.json';
import playerDef from '../../data/characters/player.json';
import sceneTuning from '../../data/tuning/scene.json';
import type { ModelDef } from '../core/content/schema';
import { IsoCamera, type CameraConfig } from '../game/camera/IsoCamera';
import { buildBody, disposeBody } from '../game/render/Model';
import { Post } from '../game/render/Post';

export type ViewMode = 'game' | 'close';

export interface Stage {
  scene: Scene;
  renderer: WebGLRenderer;
  iso: IsoCamera;
  /** The block-out player (feet at its origin), standing at the world origin. */
  player: Group;
  /** The 80 x 80 tissue floor; the Scene tab hides it behind its own room. */
  floor: Mesh;
  /** The two lights an environment grade tints (`applyBiome(scene, biome, lights.ambient, lights.sun)`). */
  lights: { ambient: HemisphereLight; sun: DirectionalLight };
  /** Called every frame with dt in seconds; returns the unsubscribe. */
  onFrame(fn: (dt: number) => void): () => void;
  /** Where the camera looks (world XZ + height) and how close: `game` is the game's pulled-back view. */
  setView(mode: ViewMode, focus: Vector3, radius?: number): void;
  /** World direction on screen-right at the game camera's yaw. */
  readonly right: Vector3;
  /** A stage env's own camera (pitch, distance in metres to the focus, vertical fov) for the game view; null = the game's. */
  setLook(look: StageLook | null): void;
}

export interface StageLook {
  pitchDeg: number;
  distance: number;
  fov?: number;
}

const gameCfg = cameraTuning as CameraConfig;
const CLOSE_PITCH = 24;

export function createStage(host: HTMLElement, base = import.meta.env.BASE_URL): Stage {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMappingExposure = sceneTuning.renderer.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color(sceneTuning.fog.color);
  scene.fog = new Fog(sceneTuning.fog.color, sceneTuning.fog.near, sceneTuning.fog.far);

  const L = sceneTuning.lights;
  const hemi = new HemisphereLight(L.hemi.sky, L.hemi.ground, L.hemi.intensity);
  scene.add(hemi);
  const key = new DirectionalLight(L.key.color, L.key.intensity);
  key.position.set(...(L.key.position as [number, number, number]));
  key.castShadow = true;
  key.shadow.mapSize.set(sceneTuning.renderer.shadowMap, sceneTuning.renderer.shadowMap);
  key.shadow.radius = L.key.shadowRadius;
  key.shadow.bias = L.key.shadowBias;
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -9;
  sc.right = sc.top = 9;
  sc.far = 60;
  scene.add(key);
  const rim = new DirectionalLight(L.rim.color, L.rim.intensity);
  rim.position.set(...(L.rim.position as [number, number, number]));
  scene.add(rim);
  const back = new DirectionalLight(L.back.color, L.back.intensity);
  back.position.set(...(L.back.position as [number, number, number]));
  scene.add(back);

  // The floor: the game's tissue texture, tinted as tuning/scene.json says.
  const F = sceneTuning.floor.texture;
  const tex = new TextureLoader().load(`${base}${F.url}`);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(F.repeat, F.repeat);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const floor = new Mesh(new PlaneGeometry(80, 80), new MeshStandardMaterial({ map: tex, color: F.tint, roughness: sceneTuning.floor.roughness }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const player = new Group();
  const model = playerDef.model as unknown as ModelDef;
  buildBody(model, model.radius, 1, player);
  player.traverse((o) => {
    if (o instanceof Mesh) o.castShadow = true;
  });
  scene.add(player);

  const cfg: CameraConfig = { ...gameCfg };
  const iso = new IsoCamera(1, cfg);
  const post = new Post(renderer, scene, iso.camera, sceneTuning.post.bloom);
  post.enabled = !new URLSearchParams(window.location.search).has('nobloom');
  const frameFns = new Set<(dt: number) => void>();

  // camera glide: focus and distance ease toward the goals; the iso camera clamps and applies
  const goalFocus = new Vector3(0, 0.9, 0);
  let goalDist = gameCfg.distance;
  let wide = true;
  let look: StageLook | null = null;
  let aspect = 1;
  const fit = (): void => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    aspect = w / h;
    renderer.setSize(w, h, false);
    post.setSize(w, h);
    iso.camera.aspect = aspect;
    iso.camera.updateProjectionMatrix();
  };
  new ResizeObserver(fit).observe(host);
  fit();

  // a portrait phone sees a narrow slice, so back the camera off to keep the same width in view
  const widthFix = (): number => Math.max(1, 1.15 / aspect);
  iso.snapTo(goalFocus);

  const stage: Stage = {
    scene,
    renderer,
    iso,
    player,
    floor,
    lights: { ambient: hemi, sun: key },
    right: new Vector3(Math.cos(iso.yaw), 0, -Math.sin(iso.yaw)),
    onFrame(fn) {
      frameFns.add(fn);
      return () => frameFns.delete(fn);
    },
    setView(mode, focus, radius = 0.5) {
      goalFocus.copy(focus);
      wide = mode === 'game';
      goalDist = wide ? (look?.distance ?? gameCfg.distance) : 3.5 + radius * 5;
    },
    setLook(l) {
      look = l;
      if (wide) goalDist = l?.distance ?? gameCfg.distance;
      const fov = l?.fov ?? gameCfg.fov;
      if (iso.camera.fov !== fov) {
        iso.camera.fov = fov;
        iso.camera.updateProjectionMatrix();
      }
    },
  };

  let last = performance.now();
  const loop = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const fn of frameFns) fn(dt);
    // close-up leans the camera down to eye the mesh from the side; the game view keeps its steep angle
    cfg.pitchDeg = MathUtils.damp(cfg.pitchDeg, wide ? (look?.pitchDeg ?? gameCfg.pitchDeg) : CLOSE_PITCH, 6, dt);
    cfg.distance = MathUtils.damp(cfg.distance, goalDist * (wide ? widthFix() : 1), 6, dt);
    iso.update(dt, goalFocus);
    post.render(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return stage;
}

/** Frees a loaded body (the shared GLB geometry stays). */
export const disposeActor = disposeBody;
