// The adaptation runtime for one character: owns adaptations (with ranks) and turns
// them into rewrites, binds, mods and procs. Scope rule: it only listens to its own
// character's event bus and only touches its own skills and effects, so a germ's
// projectile is never seen by the player's Mitosis.
import { Component, type Character } from '../character';
import type { ContentStore } from '../content/loader';
import type { CharacterDef, EffectDef, ProcDef, SkillDef, SlotDef, SlotName } from '../content/schema';
import { EVENTS } from '../content/schema';
import { effectTags, makeEffectContext, type GameEvent, type SpawnEffect, type Vec3 } from '../effects';
import { num } from '../expr';
import type { Registry } from '../registry';
import { matchTags } from '../tags';
import { collectMods, modEffect, modValue, type ResolvedMod } from './mods';
import { resolveRank } from './rank';
import { buildSkill, buildSlot, type Owned } from './rewrite';

/** What procs need to know about the world. ivy implements it on top of her physics. */
export interface WorldQueries {
  position(ch: Character): Vec3;
  /** unit, horizontal */
  aim(ch: Character): Vec3;
  facing(ch: Character): Vec3;
  nearestEnemy(ch: Character, from: Vec3, exclude?: Character): { ch: Character; pos: Vec3 } | null;
}

export interface AdaptationsOptions {
  store: Pick<ContentStore, 'content' | 'onChange'>;
  def: CharacterDef;
  registry: Registry;
  world: WorldQueries;
  /** 0..1; injectable for tests */
  random?: () => number;
}

interface ProcRuntime {
  key: string;
  adaptation: string;
  rank: number;
  rule: ProcDef;
}
interface ProcState {
  seen: number;
  readyAt: number;
}

const EVENT_SET = new Set<string>(EVENTS);
const MAX_REENTRY = 32;

export class Adaptations extends Component {
  private ranks = new Map<string, number>();
  private skills = new Map<string, SkillDef>();
  private mods: ResolvedMod[] = [];
  private procs: ProcRuntime[] = [];
  private procState = new Map<string, ProcState>();
  private time = 0;
  private tickIn = 1;
  private depthGuard = 0;
  private offs: (() => void)[] = [];

  constructor(private opts: AdaptationsOptions) {
    super();
    this.rebuild();
  }

  override onAdded(ch: Character): void {
    this.offs.push(ch.events.on('*', (type, payload) => this.onEvent(type, payload as GameEvent)));
    this.offs.push(this.opts.store.onChange(() => this.rebuild()));
  }

  override onRemoved(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  override update(dt: number): void {
    this.time += dt;
    // `tick` once a second, for timed procs ("every 3 s": on tick, every 3). Only when someone listens.
    this.tickIn -= dt;
    if (this.tickIn <= 0) {
      this.tickIn += 1;
      if (this.procs.some((p) => p.rule.on === 'tick')) this.ch.events.emit('tick', { tags: ['tick'] });
    }
  }

  // ---- owning ----

  /** First grant = rank 1; again = rank + 1, capped at maxRank. Returns the new rank. */
  grant(id: string): number {
    const def = this.opts.store.content.adaptations.get(id);
    if (!def) throw new Error(`adaptation "${id}" does not exist`);
    const rank = Math.min((this.ranks.get(id) ?? 0) + 1, def.maxRank);
    this.ranks.set(id, rank);
    this.rebuild();
    this.ch.events.emit('adaptationChanged', { id, rank });
    return rank;
  }

  /** Removes it completely (debug toggle, curses). Skills and slots go back to what the rest says. */
  revoke(id: string): void {
    if (!this.ranks.delete(id)) return;
    for (const k of [...this.procState.keys()]) if (k.startsWith(`${id}#`)) this.procState.delete(k);
    this.rebuild();
    this.ch.events.emit('adaptationChanged', { id, rank: 0 });
  }

  /** Drops every adaptation (new run). Same events as revoking one by one. */
  clear(): void {
    for (const { id } of this.owned()) this.revoke(id);
    this.procState.clear();
  }

  rankOf(id: string): number {
    return this.ranks.get(id) ?? 0;
  }

  owned(): { id: string; rank: number }[] {
    return [...this.ranks].map(([id, rank]) => ({ id, rank }));
  }

  // ---- skills + slots (SkillSource) ----

  slot(name: SlotName): SlotDef | undefined {
    return buildSlot(name, this.opts.def.slots[name], this.ownedList());
  }

  skill(id: string): SkillDef {
    const hit = this.skills.get(id);
    if (hit) return hit;
    const base = this.opts.store.content.skills.get(id);
    if (!base) throw new Error(`${this.opts.def.id}: skill "${id}" does not exist`);
    const built = buildSkill(base, this.ownedList());
    this.skills.set(id, built);
    return built;
  }

  // ---- mods ----

  /** A character stat after mods whose `match` fits this character's tags. */
  stat(name: string, base: number): number {
    return modValue(this.mods, this.ch.tags.list(), name, base);
  }

  /**
   * The spawn pipeline: effects are modded (by tags) and then handed to the effect type.
   * Give this to SkillAction/SlotController as `spawn`; procs use it too.
   */
  readonly spawn: SpawnEffect = (def, ctx) => {
    const type = this.opts.registry.effects.get(def.type);
    if (!type) throw new Error(`effect type "${def.type}" is not registered`);
    type.spawn(ctx, modEffect(def, ctx.tags, ctx.vars, this.mods, type.defaults));
  };

  // ---- procs ----

  private onEvent(type: string, payload: GameEvent): void {
    if (this.depthGuard >= MAX_REENTRY) return;
    this.depthGuard++;
    try {
      // The game emits cast/landed; jump, dash and land are derived so rules can name them.
      if (type === 'cast') {
        const tags = payload.tags ?? [];
        if (tags.includes('jump')) this.ch.events.emit('jump', { ...payload, tags });
        if (tags.includes('dash')) this.ch.events.emit('dash', { ...payload, tags });
      } else if (type === 'landed') {
        this.ch.events.emit('land', { ...payload, tags: ['land'] });
      }
      if (EVENT_SET.has(type)) this.runProcs(type, { ...payload, tags: payload.tags ?? [] });
    } finally {
      this.depthGuard--;
    }
  }

  private runProcs(type: string, ev: GameEvent): void {
    const depth = ev.depth ?? 0;
    const cfg = this.opts.store.content.config;
    if (depth >= cfg.maxProcDepth) return;
    for (const p of this.procs) {
      const r = p.rule;
      if (r.on !== type) continue;
      if (r.match && !matchTags(r.match, ev.tags)) continue;
      if (r.target && !(ev.target && matchTags(r.target, (t) => ev.target!.tags.has(t)))) continue;
      const vars = { rank: p.rank };
      if (r.min && !Object.entries(r.min).every(([k, v]) => typeof ev[k] === 'number' && (ev[k] as number) >= num(v, vars))) continue;
      const procTags = ['proc', p.adaptation, ...effectTags(r.spawn, [])];
      const state = this.stateOf(p.key);
      const cooldown = Math.max(0, modValue(this.mods, procTags, 'cooldown', r.cooldown === undefined ? 0 : num(r.cooldown, vars)));
      if (this.time < state.readyAt) continue;
      state.seen++;
      if (r.every && state.seen % r.every !== 0) continue;
      const base = r.chance === undefined ? 1 : num(r.chance, vars);
      const chance = Math.min(1, modValue(this.mods, procTags, 'chance', base) * cfg.procScale ** depth);
      const ok = (this.opts.random ?? Math.random)() < chance;
      // Every roll is reported (hit or miss) so the Systems HUD can show "Spore Shot 30% x".
      this.ch.events.emit('procRoll', { adaptation: p.adaptation, on: type, chance, ok, depth });
      if (!ok) continue;
      if (this.fire(p, ev, depth, procTags)) state.readyAt = this.time + cooldown;
    }
  }

  private fire(p: ProcRuntime, ev: GameEvent, depth: number, procTags: string[]): boolean {
    const { world } = this.opts;
    const r = p.rule;
    const self = world.position(this.ch);
    const pos = r.at === 'target' ? (ev.target ? world.position(ev.target) : ev.pos ?? self) : r.at === 'event' ? ev.pos ?? self : self;
    let dir: Vec3;
    switch (r.dir ?? 'aim') {
      case 'facing':
        dir = world.facing(this.ch);
        break;
      case 'event':
        dir = ev.dir ?? world.aim(this.ch);
        break;
      case 'nearestEnemy': {
        const e = world.nearestEnemy(this.ch, pos, ev.target);
        if (!e) return false; // nobody to send it to
        dir = unit({ x: e.pos.x - pos.x, y: 0, z: e.pos.z - pos.z }) ?? world.aim(this.ch);
        break;
      }
      default:
        dir = world.aim(this.ch);
    }
    const effect = resolveRank(r.spawn, p.rank) as EffectDef;
    const init = { ch: this.ch, action: null, vars: { rank: p.rank }, baseTags: ['proc', p.adaptation], depth: depth + 1, origin: { pos, dir, target: ev.target } };
    this.ch.events.emit('proc', { tags: procTags, depth: depth + 1, adaptation: p.adaptation, pos, dir, target: ev.target });
    this.spawn(effect, makeEffectContext(init, effect, this.spawn));
    return true;
  }

  private stateOf(key: string): ProcState {
    let s = this.procState.get(key);
    if (!s) this.procState.set(key, (s = { seen: 0, readyAt: 0 }));
    return s;
  }

  // ---- rebuild ----

  private ownedList(): Owned[] {
    const out: Owned[] = [];
    for (const [id, rank] of this.ranks) {
      const def = this.opts.store.content.adaptations.get(id);
      if (def) out.push({ def, rank });
    }
    return out;
  }

  /** After grant/revoke/hot reload. Running actions keep their def; the next one is built fresh. */
  private rebuild(): void {
    const owned = this.ownedList();
    this.skills.clear();
    this.mods = collectMods(owned);
    this.procs = owned.flatMap(({ def, rank }) =>
      def.rules.flatMap((rule, i) => ('proc' in rule ? [{ key: `${def.id}#${i}`, adaptation: def.id, rank, rule: rule.proc }] : [])),
    );
  }
}

function unit(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z);
  return len < 1e-9 ? null : { x: v.x / len, y: v.y / len, z: v.z / len };
}
