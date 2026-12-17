import { Emitter } from './events';
import { TagSet } from './tags';

/** Events every character emits on `ch.events`. Components may add more via declaration merging. */
export interface CharacterEvents {
  [type: string]: unknown;
  landed: { fallHeight: number };
  hitWall: Record<string, never>;
  hitTarget: { target: Character };
  /** a sector/ring strike resolved (hit or whiff): where, which way, how far and wide */
  strike: { pos: { x: number; y: number; z: number }; dir: { x: number; z: number }; radius: number; arc: number };
  actionStart: { id: string };
  actionEnd: { id: string; reason: string };
  cast: { skill: string; tags: readonly string[] };
  adaptationChanged: { id: string; rank: number };
  /** a proc rule passed its filters and rolled its chance */
  procRoll: { adaptation: string; on: string; chance: number; ok: boolean; depth: number };
  finisher: { skill: string; tags: readonly string[] };
  chargeFull: { skill: string; tags: readonly string[] };
  stateStart: { action: string; state: string; index: number };
}

export type Ctor<T> = abstract new (...args: any[]) => T;

/** A character is a list of components. Components own default behaviour. */
export abstract class Component {
  private _ch: Character | null = null;

  get ch(): Character {
    if (!this._ch) throw new Error(`${this.constructor.name} is not on a character`);
    return this._ch;
  }

  /** @internal called by Character.add/remove */
  _attach(ch: Character | null): void {
    this._ch = ch;
  }

  onAdded(_ch: Character): void {}
  update(_dt: number): void {}
  onRemoved(): void {}
}

/**
 * Field overrides with a stack per (object, field). Actions never hand-restore:
 * they push values, and releasing the handle puts back whatever is underneath,
 * even when handles are released out of order.
 */
export class OverrideStack {
  private fields = new Map<object, Map<string, { base: unknown; entries: { id: number; value: unknown }[] }>>();
  private nextId = 1;

  push<T extends object>(target: T, values: Partial<T>): () => void {
    const id = this.nextId++;
    let byField = this.fields.get(target);
    if (!byField) this.fields.set(target, (byField = new Map()));
    const rec = target as Record<string, unknown>;
    const keys = Object.keys(values);
    for (const key of keys) {
      let f = byField.get(key);
      if (!f) byField.set(key, (f = { base: rec[key], entries: [] }));
      const value = (values as Record<string, unknown>)[key];
      f.entries.push({ id, value });
      rec[key] = value;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key of keys) {
        const f = byField.get(key);
        if (!f) continue;
        f.entries = f.entries.filter((e) => e.id !== id);
        const top = f.entries[f.entries.length - 1];
        rec[key] = top ? top.value : f.base;
        if (!top) byField.delete(key);
      }
      if (byField.size === 0) this.fields.delete(target);
    };
  }

  /** Puts every overridden field back to its base and forgets all handles (stale handles become no-ops). */
  reset(): void {
    for (const [target, byField] of this.fields) {
      for (const [key, f] of byField) (target as Record<string, unknown>)[key] = f.base;
      byField.clear();
    }
    this.fields.clear();
  }

  /** Number of active overridden fields (0 when nothing is stuck). */
  get size(): number {
    let n = 0;
    for (const m of this.fields.values()) n += m.size;
    return n;
  }
}

/** Collects cleanups and runs them all, newest first, exactly once. */
export class Scope {
  private cleanups: (() => void)[] = [];

  constructor(private overrides: OverrideStack) {}

  override<T extends object>(target: T, values: Partial<T>): void {
    this.cleanups.push(this.overrides.push(target, values));
  }

  add(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }

  release(): void {
    const list = this.cleanups;
    this.cleanups = [];
    for (let i = list.length - 1; i >= 0; i--) list[i]!();
  }
}

let nextCharacterId = 1;

export class Character {
  readonly uid = nextCharacterId++;
  readonly tags = new TagSet();
  readonly events = new Emitter<CharacterEvents>();
  readonly overrides = new OverrideStack();
  private components: Component[] = [];

  /** `defId` = the character file id (player, chaser...). */
  constructor(readonly defId: string = 'character') {}

  add<T extends Component>(c: T): T {
    this.components.push(c);
    c._attach(this);
    c.onAdded(this);
    return c;
  }

  remove(c: Component): void {
    const i = this.components.indexOf(c);
    if (i < 0) return;
    this.components.splice(i, 1);
    c.onRemoved();
    c._attach(null);
  }

  /** The component of this class (or subclass). Throws if missing: a missing component is a setup bug. */
  get<T extends Component>(cls: Ctor<T>): T {
    const c = this.find(cls);
    if (!c) throw new Error(`${this.defId} has no ${cls.name}`);
    return c;
  }

  find<T extends Component>(cls: Ctor<T>): T | undefined {
    return this.components.find((c): c is T => c instanceof cls);
  }

  /** Components update in the order they were added. */
  update(dt: number): void {
    for (const c of [...this.components]) c.update(dt);
  }

  scope(): Scope {
    return new Scope(this.overrides);
  }
}
