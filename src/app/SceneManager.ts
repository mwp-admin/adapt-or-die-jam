import type { WebGLRenderer } from 'three';
import type { Input } from '../input/Input';
import type { Town } from '../meta';
import type { Prompt } from '../ui/Hud';
import type { UiRoot } from '../ui/UiRoot';

/** What every scene gets: input, the shared canvas size, and a way to switch scene. */
export interface AppContext {
  input: Input;
  renderer: WebGLRenderer;
  /** The single shared "E: ..." prompt. Scenes clear it on exit. */
  prompt: Prompt;
  /** The save-backed town: resources, buildings, loadout. Read and write through its methods only. */
  town: Town;
  /** Panels, dialog, resource HUD, run summary (nova). */
  ui: UiRoot;
  go(scene: SceneId, params?: SceneParams): void;
}

export type SceneId = 'town' | 'map' | 'run';

/** Passed from one scene to the next, e.g. which incursion the run is. */
export type SceneParams = Record<string, unknown>;

export interface Scene {
  readonly id: SceneId;
  readonly label: string;
  /** Build the scene. Called every time it is entered. */
  enter(ctx: AppContext, params: SceneParams): void;
  /** Fixed-step simulation. */
  update(dt: number): void;
  /** Draw. alpha = fixed-step interpolation 0..1. */
  render(alpha: number, aspect: number): void;
  /** Free everything created in enter(). */
  exit(): void;
}

/** Owns the active scene. Switching is deferred to the frame boundary, so a scene can call go() from update(). */
export class SceneManager {
  private scenes = new Map<SceneId, Scene>();
  private current: Scene | null = null;
  private pending: { id: SceneId; params: SceneParams } | null = null;

  constructor(private ctx: Omit<AppContext, 'go'>) {}

  register(scene: Scene): void {
    this.scenes.set(scene.id, scene);
  }

  get active(): Scene | null {
    return this.current;
  }

  go(id: SceneId, params: SceneParams = {}): void {
    if (!this.scenes.has(id)) throw new Error(`unknown scene "${id}"`);
    this.pending = { id, params };
  }

  /** Apply a queued switch. Call once per frame, before update. */
  flush(): void {
    if (!this.pending) return;
    const { id, params } = this.pending;
    const next = this.scenes.get(id)!;
    this.pending = null;
    this.current?.exit();
    this.current = next;
    next.enter({ ...this.ctx, go: (sid, p) => this.go(sid, p) }, params);
  }

  update(dt: number): void {
    this.current?.update(dt);
  }

  render(alpha: number, aspect: number): void {
    this.current?.render(alpha, aspect);
  }
}
