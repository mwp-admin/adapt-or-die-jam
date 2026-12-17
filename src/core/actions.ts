import { Component } from './character';

export type EndReason = 'finished' | 'interrupted' | 'death' | 'error';

/** Anything the ActionController can run: Start, Update, End. */
export interface Action {
  readonly id: string;
  readonly priority: number;
  /** True while same-priority actions may cut in (combo window). */
  readonly interruptible: boolean;
  /** Set by the action when it has nothing left to do. */
  readonly done: boolean;
  start(): void;
  update(dt: number): void;
  /** Always runs exactly once: on finish, interrupt, death or error. Must restore everything. */
  end(reason: EndReason): void;
}

export interface StartOptions {
  /** Skip the priority/interruptible check (hold taking over its own tap, death). */
  force?: boolean;
}

/** One action at a time. Higher priority interrupts; same priority only in an interruptible window. */
export class ActionController extends Component {
  private _current: Action | null = null;
  private ending = false;

  get current(): Action | null {
    return this._current;
  }

  canStart(next: Action): boolean {
    const cur = this._current;
    if (!cur) return true;
    if (next.priority > cur.priority) return true;
    return next.priority === cur.priority && cur.interruptible;
  }

  tryStart(next: Action, opts: StartOptions = {}): boolean {
    if (this.ending) throw new Error(`cannot start ${next.id} from inside an action's end()`);
    if (!opts.force && !this.canStart(next)) return false;
    if (this._current) this.endCurrent('interrupted');
    this._current = next;
    this.ch.events.emit('actionStart', { id: next.id });
    try {
      next.start();
    } catch (e) {
      this.endCurrent('error');
      throw e;
    }
    if (next.done && this._current === next) this.endCurrent('finished');
    return true;
  }

  forceEnd(reason: EndReason = 'interrupted'): void {
    if (this._current) this.endCurrent(reason);
  }

  override update(dt: number): void {
    const cur = this._current;
    if (!cur) {
      // Safety net: only actions push overrides, so with none running anything left over is a leak.
      if (this.ch.overrides.size > 0) this.ch.overrides.reset();
      return;
    }
    try {
      cur.update(dt);
    } catch (e) {
      if (this._current === cur) this.endCurrent('error');
      throw e;
    }
    if (cur.done && this._current === cur) this.endCurrent('finished');
  }

  override onRemoved(): void {
    this.forceEnd('interrupted');
  }

  private endCurrent(reason: EndReason): void {
    const cur = this._current;
    if (!cur) return;
    this._current = null;
    this.ending = true;
    try {
      cur.end(reason);
    } finally {
      this.ending = false;
      this.ch.events.emit('actionEnd', { id: cur.id, reason });
    }
  }
}
