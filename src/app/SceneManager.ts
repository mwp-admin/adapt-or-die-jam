import type { WebGLRenderer } from 'three';
import type { Input } from '../input/Input';

/** What every scene gets: input, the shared canvas size, and a way to switch scene. */
export interface AppContext {
  input: Input;
  renderer: WebGLRenderer;
  go(scene: SceneId): void;
}

export type SceneId = 'town' | 'map' | 'run';

export interface Scene {
  readonly id: SceneId;
  readonly label: string;
  /** Build the scene. Called every time it is entered. */
  enter(ctx: AppContext): void;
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
  private pending: SceneId | null = null;

  constructor(private ctx: Omit<AppContext, 'go'>) {}

  register(scene: Scene): void {
    this.scenes.set(scene.id, scene);
  }

  get active(): Scene | null {
    return this.current;
  }

  go(id: SceneId): void {
    if (!this.scenes.has(id)) throw new Error(`unknown scene "${id}"`);
    this.pending = id;
  }

  /** Apply a queued switch. Call once per frame, before update. */
  flush(): void {
    if (!this.pending) return;
    const next = this.scenes.get(this.pending)!;
    this.pending = null;
    this.current?.exit();
    this.current = next;
    next.enter({ ...this.ctx, go: (id) => this.go(id) });
  }

  update(dt: number): void {
    this.current?.update(dt);
  }

  render(alpha: number, aspect: number): void {
    this.current?.render(alpha, aspect);
  }
}
