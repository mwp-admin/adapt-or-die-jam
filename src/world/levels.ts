import { Emitter } from '../core/events';
import type { Town } from '../meta';

/** Where the town reads building levels from. rex's `Town` plugs in via a two-line adapter (see main.ts). */
export interface LevelSource {
  levelOf(buildingId: string): number;
  /** Fires after any level change. Returns an unsubscribe function. */
  onChange(fn: () => void): () => void;
}

/** Stand-in used until the real Town API is wired, and by tests/debug: plain levels you can set. */
export class StaticLevels implements LevelSource {
  private levels = new Map<string, number>();
  private emitter = new Emitter<{ change: [] }>();

  constructor(initial: Record<string, number> = {}) {
    for (const [id, n] of Object.entries(initial)) this.levels.set(id, n);
  }

  levelOf(id: string): number {
    return this.levels.get(id) ?? 0;
  }

  set(id: string, level: number): void {
    this.levels.set(id, level);
    this.emitter.emit('change', []);
  }

  onChange(fn: () => void): () => void {
    return this.emitter.on('change', () => fn());
  }
}

/** Adapter for rex's Town: the building level comes straight from the save state, repainted on every change. */
export function townLevels(town: Town): LevelSource {
  return {
    levelOf: (id) => town.buildingLevel(id),
    onChange: (fn) => town.onChange(fn),
  };
}
