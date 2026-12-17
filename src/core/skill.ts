// A skill from data, run as an Action: a sequence of states. Each state turns on
// its behaviour tags, spawns its effects and ends on duration or exitOn.
// Everything a state changes lives in a Scope, so End restores it on any exit.
import type { Action, EndReason } from './actions';
import type { Character, Scope } from './character';
import type { EffectDef, SkillDef, StateDef } from './content/schema';
import { num, type Vars } from './expr';
import { makeEffectContext, type SpawnEffect } from './effects';
import type { Registry, TagBehaviour, TagContext } from './registry';
import { matchTags } from './tags';

/** exitOn signals that come from character events (release comes from the slot layer). */
const EVENT_EXITS = ['landed', 'hitWall', 'hitTarget'] as const;

export interface SkillActionOptions {
  registry: Registry;
  /** Defaults to calling the registered effect type. The adaptation runtime wraps this (mods, events). */
  spawn?: SpawnEffect;
  /** Tags added on top of the skill's own (the slot layer adds `finisher` to a combo's last step). */
  extraTags?: readonly string[];
}

interface ActiveTag {
  behaviour: TagBehaviour<never> | undefined;
  ctx: TagContext<never>;
}

export class SkillAction implements Action {
  readonly id: string;
  readonly priority: number;
  readonly vars: Vars = {};
  /** skill tags + extra tags: what the action is, for status tags, events and effects */
  readonly tags: readonly string[];
  /** state index; equals states.length when done */
  stateIndex = -1;
  stateTime = 0;
  /** the button that started this action was released (sticky) */
  released = false;

  private actionScope: Scope | null = null;
  private stateScope: Scope | null = null;
  private activeTags: ActiveTag[] = [];
  private pendingEffects: EffectDef[] = [];
  private stateDuration = 0;
  private exitNow = false;
  private ended = false;
  private cancelled = false;

  constructor(
    readonly def: SkillDef,
    readonly ch: Character,
    private opts: SkillActionOptions,
  ) {
    this.id = def.id;
    this.priority = def.priority;
    this.tags = [...new Set([...def.tags, ...(opts.extraTags ?? [])])];
  }

  get state(): StateDef | undefined {
    return this.def.states[this.stateIndex];
  }

  /** how far through the current state (0..1): what a wind-up animation builds on */
  get stateProgress(): number {
    return this.stateDuration > 0 ? Math.min(1, this.stateTime / this.stateDuration) : 1;
  }

  get interruptible(): boolean {
    return this.state?.interruptible ?? false;
  }

  get done(): boolean {
    return this.stateIndex >= this.def.states.length;
  }

  /** Skill-level `requires` against the character's status tags. */
  canStart(): boolean {
    return !this.def.requires || matchTags(this.def.requires, (t) => this.ch.tags.has(t));
  }

  start(): void {
    this.actionScope = this.ch.scope();
    for (const t of this.tags) this.actionScope.add(this.ch.tags.add(t));
    for (const ev of EVENT_EXITS) {
      this.actionScope.add(this.ch.events.on(ev, () => this.signal(ev)));
    }
    this.ch.events.emit('cast', { skill: this.id, tags: this.tags });
    if (this.tags.includes('finisher') && !this.ended) {
      this.ch.events.emit('finisher', { skill: this.id, tags: this.tags });
    }
    // A cast/finisher listener may have cut this action in before it entered a state; end() already ran.
    if (this.ended) return;
    this.enterState(0);
  }

  /** Drops the rest of the skill (a tag calls it from `end` or `update`). The current state still ends normally. */
  cancel(): void {
    if (!this.ended) this.cancelled = true;
  }

  /** exitOn signal: 'release' | 'landed' | 'hitWall' | 'hitTarget'. */
  signal(kind: string): void {
    if (kind === 'release') this.released = true;
    if (this.state?.exitOn?.includes(kind as never)) this.exitNow = true;
  }

  update(dt: number): void {
    if (this.done || this.ended) return;
    this.stateTime += dt;
    for (const t of this.activeTags) t.behaviour?.update?.(t.ctx, dt);
    this.spawnDue();
    if (this.exitNow || this.stateTime >= this.stateDuration - 1e-9) {
      this.exitState();
      this.enterState(this.stateIndex + 1);
    }
  }

  end(_reason: EndReason): void {
    if (this.ended) return;
    this.ended = true;
    this.exitState();
    this.actionScope?.release();
    this.actionScope = null;
  }

  private enterState(index: number): void {
    // A stateStart listener or tag start() may end the action: never open a state after end().
    if (this.ended) return;
    if (this.cancelled) index = this.def.states.length;
    this.stateIndex = index;
    this.stateTime = 0;
    this.exitNow = false;
    const state = this.state;
    if (!state) return;
    this.stateDuration = num(state.duration, this.vars);
    const scope = (this.stateScope = this.ch.scope());

    // steer/gravity/face go to tag behaviours of the same name (ivy's Mover/Rigidbody).
    const tagData: [string, unknown][] = [];
    if (state.steer !== undefined) tagData.push(['steer', num(state.steer, this.vars)]);
    if (state.gravity !== undefined) tagData.push(['gravity', num(state.gravity, this.vars)]);
    if (state.face !== undefined) tagData.push(['face', state.face]);
    for (const [name, data] of Object.entries(state.tags ?? {})) {
      scope.add(this.ch.tags.add(name));
      tagData.push([name, data]);
    }
    this.activeTags = tagData.map(([name, raw]) => {
      const behaviour = this.opts.registry.tags.get(name);
      const data = behaviour?.schema ? parseTagData(behaviour, name, raw, this.id, state.name) : raw;
      return { behaviour, ctx: { ch: this.ch, data: data as never, scope, action: this, state, vars: this.vars } };
    });
    scope.add(() => {
      for (let i = this.activeTags.length - 1; i >= 0; i--) {
        const t = this.activeTags[i]!;
        t.behaviour?.end?.(t.ctx);
      }
      this.activeTags = [];
    });
    for (const t of this.activeTags) t.behaviour?.start?.(t.ctx);

    this.pendingEffects = [...(state.effects ?? [])];
    this.ch.events.emit('stateStart', { action: this.id, state: state.name, index });
    if (this.released && state.exitOn?.includes('release')) this.exitNow = true;
    // Already on the ground: no `landed` event will come, so exit now instead of waiting out the duration.
    if (state.exitOn?.includes('landed') && this.ch.tags.has('grounded')) this.exitNow = true;
    this.spawnDue();
  }

  private exitState(): void {
    this.stateScope?.release();
    this.stateScope = null;
    this.pendingEffects = [];
  }

  private spawnDue(): void {
    if (this.pendingEffects.length === 0) return;
    const due = this.pendingEffects.filter((e) => num(e.at ?? 0, this.vars) <= this.stateTime + 1e-9);
    if (due.length === 0) return;
    this.pendingEffects = this.pendingEffects.filter((e) => !due.includes(e));
    for (const def of due) {
      const spawn = this.opts.spawn ?? defaultSpawn(this.opts.registry);
      const init = { ch: this.ch, action: this, vars: this.vars, baseTags: this.tags, depth: 0 };
      spawn(def, makeEffectContext(init, def, spawn));
    }
  }
}

function defaultSpawn(registry: Registry): SpawnEffect {
  return (def, ctx) => {
    const type = registry.effects.get(def.type);
    if (!type) throw new Error(`effect type "${def.type}" is not registered`);
    type.spawn(ctx, def);
  };
}

function parseTagData(b: TagBehaviour<never>, name: string, raw: unknown, skill: string, state: string): unknown {
  const r = b.schema!.safeParse(raw);
  if (r.success) return r.data;
  const why = r.error.issues.map((i) => `${i.path.join('.') || name}: ${i.message}`).join('; ');
  throw new Error(`skill ${skill} › state ${state} › tag ${name}: ${why}`);
}
