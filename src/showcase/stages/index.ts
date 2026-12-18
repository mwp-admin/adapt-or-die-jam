// Stage envs for the showcase (vex wiring; atlas fills the arena, echo fills the light and the bolt).
// A moment with `stage: "<id>"` plays inside one: its arena, its lighting, its camera, all data in `<id>.json`.
// The env builds into the stage's scene and puts everything back on dispose.
import { Color, DirectionalLight, Fog, Group, HemisphereLight, type Object3D, Vector3 } from 'three';
import type { BoltCfg } from '../../game/render/Bolt';
import type { Stage } from '../stage';
import { buildBrainArena } from './brainArena';
import { buildBrainFx } from './brainFx';
import brain from './brain.json';

export interface StageCamera {
  pitchDeg: number;
  distance: number;
  fov?: number;
  /** where the camera looks (x, y, z) */
  focus: [number, number, number];
}

export interface StageLight {
  background: string;
  fog?: { color: string; near: number; far: number };
  ambient: { sky: string; ground: string; intensity: number };
  /** multiplies every directional light of the stage (0 = only emissives and ambient light the scene) */
  directional: number;
  /** tint for the stage's directional lights (the game's key is warm; the Brain has no warm key) */
  directionalColor?: string;
  /** the game's two coloured fill lights, set outright (not scaled by `directional`) */
  rim?: { color: string; intensity: number };
  back?: { color: string; intensity: number };
}

export interface StageTree {
  x: number;
  z: number;
  height: number;
  color: string;
  glow: string;
}

export interface StageConfig {
  id: string;
  camera: StageCamera;
  arena: Record<string, unknown> & { half: number; turnDeg: number };
  trees: StageTree[];
  light: StageLight;
  /** crown-to-crown bolt: tree indices, crown height, colour, re-roll rate; the rest is `BoltCfg` (echo) */
  bolt?: { from: number; to: number; y: number; color: string; hz: number } & Partial<Pick<BoltCfg, 'segments' | 'jitter' | 'arch' | 'glow' | 'core' | 'coreColor' | 'intensity' | 'forks' | 'forkLen' | 'forkAngle' | 'forkDroop' | 'strands' | 'strandGap' | 'sparks'>> & {
    /** cyan point lights: one over each crown and `along` on the bolt; `range` m, `flicker` follows the bolt's level (0..1) */
    light?: { color: string; crown: number; along: number[]; alongIntensity: number; range: number; height: number; flicker: number };
  };
}

/** What an arena or fx builder hands back: things in the scene, ticked every frame, freed on dispose. */
export interface StagePart {
  group: Object3D;
  update?(time: number, dt: number): void;
  dispose?(): void;
}

export interface StageEnv {
  id: string;
  camera: StageCamera;
  dispose(): void;
}

const CONFIGS: Record<string, StageConfig> = { brain: brain as unknown as StageConfig };
const BUILDERS: Record<string, ((cfg: StageConfig, stage: Stage) => StagePart)[]> = { brain: [buildBrainArena, buildBrainFx] };

export function stageConfig(id: string): StageConfig | undefined {
  return CONFIGS[id];
}

/** Builds the env `id` into the stage: arena, fx, light, camera. Returns null for an unknown id. */
export function mountStageEnv(stage: Stage, id: string): StageEnv | null {
  const cfg = CONFIGS[id];
  if (!cfg) return null;
  const { scene } = stage;
  const group = new Group();
  scene.add(group);

  // remember what the lighting looked like, so the other tabs get it back
  const saved = { background: scene.background, fog: scene.fog, lights: [] as { l: DirectionalLight | HemisphereLight; i: number; sky?: Color; ground?: Color; tint?: Color }[], floor: stage.floor.visible };
  scene.traverse((o) => {
    if (o instanceof DirectionalLight) saved.lights.push({ l: o, i: o.intensity, tint: o.color.clone() });
    else if (o instanceof HemisphereLight) saved.lights.push({ l: o, i: o.intensity, sky: o.color.clone(), ground: o.groundColor.clone() });
  });
  const L = cfg.light;
  scene.background = new Color(L.background);
  scene.fog = L.fog ? new Fog(L.fog.color, L.fog.near, L.fog.far) : null;
  for (const s of saved.lights) {
    const fill = s.l === stage.lights.rim ? L.rim : s.l === stage.lights.back ? L.back : undefined;
    if (fill) {
      s.l.color.set(fill.color);
      s.l.intensity = fill.intensity;
    } else if (s.l instanceof DirectionalLight) {
      s.l.intensity = s.i * L.directional;
      if (L.directionalColor) s.l.color.set(L.directionalColor);
    }
    else {
      s.l.color.set(L.ambient.sky);
      s.l.groundColor.set(L.ambient.ground);
      s.l.intensity = L.ambient.intensity;
    }
  }
  stage.floor.visible = false;

  const parts = BUILDERS[id]!.map((b) => b(cfg, stage));
  for (const p of parts) group.add(p.group);
  const off = stage.onFrame((dt) => {
    const t = performance.now() / 1000;
    for (const p of parts) p.update?.(t, dt);
  });
  stage.setLook({ pitchDeg: cfg.camera.pitchDeg, distance: cfg.camera.distance, fov: cfg.camera.fov });

  return {
    id,
    camera: cfg.camera,
    dispose() {
      off();
      for (const p of parts) p.dispose?.();
      scene.remove(group);
      scene.background = saved.background;
      scene.fog = saved.fog;
      for (const s of saved.lights) {
        s.l.intensity = s.i;
        if (s.l instanceof DirectionalLight) s.l.color.copy(s.tint!);
        else {
          s.l.color.copy(s.sky!);
          s.l.groundColor.copy(s.ground!);
        }
      }
      stage.floor.visible = saved.floor;
      stage.setLook(null);
    },
  };
}

export const stageFocus = (env: StageEnv): Vector3 => new Vector3(...env.camera.focus);
