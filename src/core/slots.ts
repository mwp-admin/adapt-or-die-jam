// Slot input layer: turns button edges into skills. Tap = combo step (fires on press),
// hold = the alternate skill that takes over the press's own action at holdTime,
// repeat = keep pressing the combo while the button stays down (grounded only).
// AI presses the same slots as the player; nothing here knows a skill's id.
import { Component } from './character';
import { ActionController } from './actions';
import type { ContentStore } from './content/loader';
import type { CharacterDef, SkillDef, SlotDef, SlotName } from './content/schema';
import { SLOTS } from './content/schema';
import { num } from './expr';
import type { Registry } from './registry';
import type { SpawnEffect } from './effects';
import { SkillAction } from './skill';

/** What InputComponent (player and AI) offers. Edges are true for one tick. */
export interface InputSource {
  down(button: SlotName): boolean;
  held(button: SlotName): boolean;
  up(button: SlotName): boolean;
}

/**
 * Where slot definitions and skills come from. The adaptation runtime supplies
 * a dynamic one (binds, rewrites); this module only asks.
 */
export interface SkillSource {
  slot(name: SlotName): SlotDef | undefined;
  skill(id: string): SkillDef;
}

/** Plain data: a character file's slots and the content's skills (follows hot reload). */
export class ContentSkillSource implements SkillSource {
  constructor(private store: Pick<ContentStore, 'content'>, private def: CharacterDef) {}
  slot(name: SlotName): SlotDef | undefined {
    return this.def.slots[name];
  }
  skill(id: string): SkillDef {
    const s = this.store.content.skills.get(id);
    if (!s) throw new Error(`${this.def.id}: skill "${id}" does not exist`);
    return s;
  }
}

export const DEFAULT_HOLD_TIME = 0.2;
export const DEFAULT_COMBO_GRACE = 0.15;

export interface SlotControllerOptions {
  input: InputSource;
  source: SkillSource;
  registry: Registry;
  spawn?: SpawnEffect;
  /** seconds a failed press is retried (config.inputBuffer) */
  inputBuffer?: number;
}

/** The skills a press resolved to. Chosen once at press time (airborne or not). */
interface Variant {
  tap: readonly string[];
  hold?: string;
  holdTime: number;
  comboGrace: number;
  combo: boolean;
  repeat: boolean;
}

interface SlotState {
  /** button physically down since the press */
  pressed: boolean;
  variant: Variant | null;
  heldFor: number;
  holdFired: boolean;
  /** buffered press: seconds left to retry */
  pending: number | null;
  /** action this press (or its hold) started; release signals it */
  active: SkillAction | null;
  /** last action of this slot, for the combo window */
  last: SkillAction | null;
  lastEndedAt: number | null;
  /** index of the last tap step, -1 = no combo running */
  step: number;
}

const newSlot = (): SlotState => ({
  pressed: false, variant: null, heldFor: 0, holdFired: false, pending: null,
  active: null, last: null, lastEndedAt: null, step: -1,
});

export class SlotController extends Component {
  private slots = new Map<SlotName, SlotState>();
  private cooldownAt = new Map<string, number>();
  private time = 0;
  private starting = false;
  private off: (() => void) | null = null;

  constructor(private opts: SlotControllerOptions) {
    super();
    for (const s of SLOTS) this.slots.set(s, newSlot());
  }

  private get ac(): ActionController {
    return this.ch.get(ActionController);
  }

  override onAdded(): void {
    this.off = this.ch.events.on('actionEnd', (e) => {
      for (const st of this.slots.values()) {
        if (!st.last || st.last.id !== e.id || st.lastEndedAt !== null) continue;
        st.lastEndedAt = this.time;
        // Cut short from outside (stagger, death): the combo starts over.
        if (e.reason !== 'finished' && !this.starting) st.step = -1;
      }
    });
  }

  override onRemoved(): void {
    this.off?.();
    this.off = null;
  }

  /** Seconds until `skillId` can start again (0 = ready). */
  cooldownLeft(skillId: string): number {
    return Math.max(0, (this.cooldownAt.get(skillId) ?? 0) - this.time);
  }

  /** For the debug panel. */
  debug(): Record<string, { step: number; pending: boolean; pressed: boolean }> {
    return Object.fromEntries([...this.slots].map(([n, s]) => [n, { step: s.step, pending: s.pending !== null, pressed: s.pressed }]));
  }

  override update(dt: number): void {
    this.time += dt;
    const { input } = this.opts;
    for (const [name, st] of this.slots) {
      if (input.down(name)) this.press(name, st);
      else this.retry(name, st, dt);
      if (!st.pressed) continue;
      if (input.up(name) || !input.held(name)) {
        st.pressed = false;
        if (st.active && this.ac.current === st.active) st.active.signal('release');
      } else if (st.variant?.hold && !st.holdFired) {
        st.heldFor += dt;
        if (st.heldFor >= st.variant.holdTime - 1e-9) this.fireHold(name, st);
      } else if (st.variant?.repeat && st.pending === null && !this.airborne()) {
        // Fails quietly until the running step reaches its interruptible window.
        this.startTap(name, st);
      }
    }
  }

  private press(name: SlotName, st: SlotState): void {
    const def = this.opts.source.slot(name);
    if (!def) return;
    st.variant = this.variantFor(def);
    st.pressed = true;
    st.heldFor = 0;
    st.holdFired = false;
    st.active = null;
    st.pending = null;
    if (st.variant.tap.length === 0) return;
    if (!this.startTap(name, st)) st.pending = this.opts.inputBuffer ?? 0.12;
  }

  private retry(name: SlotName, st: SlotState, dt: number): void {
    if (st.pending === null) return;
    if (this.startTap(name, st)) st.pending = null;
    else {
      st.pending -= dt;
      if (st.pending <= 0) st.pending = null;
    }
  }

  /** Air variants replace ground ones when the slot defines any (coyote time counts as grounded). */
  private airborne(): boolean {
    return this.ch.tags.has('airborne') && !this.ch.tags.has('grounded');
  }

  private variantFor(def: SlotDef): Variant {
    const air = this.airborne() && (def.airTap || def.airHold);
    const base = { holdTime: def.holdTime ?? DEFAULT_HOLD_TIME, comboGrace: def.comboGrace ?? DEFAULT_COMBO_GRACE };
    if (air) return { ...base, tap: def.airTap ? [def.airTap] : [], hold: def.airHold, combo: false, repeat: false };
    const tap = def.tap ?? [];
    return { ...base, tap, hold: def.hold, combo: tap.length > 1, repeat: def.repeat === true && tap.length > 0 };
  }

  private nextStep(st: SlotState, v: Variant): number {
    if (!v.combo || st.step < 0 || !st.last) return 0;
    const inWindow =
      this.ac.current === st.last || (st.lastEndedAt !== null && this.time - st.lastEndedAt <= v.comboGrace + 1e-9);
    const next = st.step + 1;
    return inWindow && next < v.tap.length ? next : 0;
  }

  private startTap(name: SlotName, st: SlotState): boolean {
    const v = st.variant!;
    const step = this.nextStep(st, v);
    const finisher = v.combo && step === v.tap.length - 1;
    const action = this.begin(v.tap[step]!, finisher ? ['finisher'] : [], false);
    if (!action) return false;
    st.step = v.combo ? step : -1;
    this.afterStart(name, st, action);
    return true;
  }

  private fireHold(name: SlotName, st: SlotState): void {
    const v = st.variant!;
    st.holdFired = true;
    st.pending = null;
    // Only takes over its own press's action; if something else is running, the hold is dropped.
    const own = st.active !== null && this.ac.current === st.active;
    const action = this.begin(v.hold!, [], own);
    if (!action) return;
    st.step = -1;
    this.afterStart(name, st, action);
  }

  private afterStart(name: SlotName, st: SlotState, action: SkillAction): void {
    st.active = action;
    st.last = action;
    st.lastEndedAt = null;
    // Buffered or very short taps: the button is already up, so the action sees its release.
    if (!this.opts.input.held(name)) action.signal('release');
  }

  /** Cooldown, requires, priority. Returns the started action or null. */
  private begin(skillId: string, extraTags: string[], force: boolean): SkillAction | null {
    if (this.ch.tags.has('dead')) return null;
    const def = this.opts.source.skill(skillId);
    if (this.cooldownLeft(def.id) > 0) return null;
    const action = new SkillAction(def, this.ch, { registry: this.opts.registry, spawn: this.opts.spawn, extraTags });
    if (!action.canStart()) return null;
    this.starting = true;
    try {
      if (!this.ac.tryStart(action, { force })) return null;
    } finally {
      this.starting = false;
    }
    const cd = num(def.cooldown, {});
    if (cd > 0) this.cooldownAt.set(def.id, this.time + cd);
    return action;
  }
}
