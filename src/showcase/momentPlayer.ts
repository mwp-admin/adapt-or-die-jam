// The Moment engine (kai), shared by the Moments tab and the Scene tab: the REAL game plays a scripted fight on the stage:
// real characters, real skills, real models and animation, the real hit/telegraph/screen effects and sfx, looping.
// Nothing here is a stand-in: a moment is only data (who stands where, which button each actor presses when), see
// MomentEntry and `moments` / `scene` in public/samples/showcase.json.
import { Vector2, Vector3 } from 'three';
import sfxTuning from '../../data/tuning/sfx.json';
import type { CharacterDef } from '../core';
import { spawnGerm } from '../game/ai';
import { bootGame, type Game } from '../game/boot';
import type { FeelSink } from '../game/combat/CombatWorld';
import { HealthComponent } from '../game/combat/HealthComponent';
import { stepCharacter } from '../game/combat/HitstopComponent';
import { AIInput } from '../game/input/AIInput';
import type { Button } from '../game/input/Input';
import { type WeaponSlots, withLoadout } from '../game/loadout';
import { PhysicsWorld } from '../game/physics/World';
import { RunRenderer } from '../game/render/RunRenderer';
import { type Body, spawnCharacter } from '../game/spawn';
import { playOnce } from './audio';
import type { Stage } from './stage';

/** Who an actor aims at: the nearest living other actor, the player, or a fixed direction. */
export type Aim = 'target' | 'player' | [number, number];

export interface MomentStep {
  /** seconds from the start of the loop */
  t: number;
  /** who presses: `player` (default) or a target id (`g0`, `g1`, ... by order in `targets`, or its own `id`) */
  actor?: string;
  press?: Button;
  /** keep the button down this long (s); without it the press is a tap */
  hold?: number;
  aim?: Aim;
  /** walk this way (world x, z) for `moveFor` seconds */
  move?: [number, number];
  moveFor?: number;
  /** walk up to the nearest living other actor (stopping at arm's reach) for this many seconds, facing it */
  chase?: number;
  /** a germ walks in at this step (Scene mode); gets the id `s<n>` unless it names one */
  spawn?: MomentTarget;
  /** a named beat for the host to show (Scene mode: `hud:dna:<0..1>`, `hud:pick`, ...) */
  cue?: string;
}

export interface MomentTarget {
  id?: string;
  /** a character id from data/characters */
  who: string;
  x: number;
  z: number;
  /** more or less hit points than the data says (a dummy that survives the whole combo) */
  hp?: number;
  /** let the germ's own brain run (default: it stands still until the script moves or presses for it) */
  brain?: boolean;
}

export interface MomentEntry {
  id: string;
  name: string;
  group?: string;
  note?: string;
  /** seconds per loop */
  loop: number;
  /** a weapon from data/meta/weapons for the player (default sword) */
  weapon?: string;
  /** the player's hit points (default: the data's) */
  hp?: number;
  /** start the loop with this many hit points left (the low-HP look) */
  hpNow?: number;
  player?: { x: number; z: number };
  /** play inside this stage env (src/showcase/stages): its arena, light and camera; the camera then holds its focus */
  stage?: string;
  targets: MomentTarget[];
  script: MomentStep[];
}

const WEAPONS: Record<string, WeaponSlots & { id: string }> = {};
for (const w of Object.values(import.meta.glob('../../data/meta/weapons/*.json', { eager: true, import: 'default' })) as (WeaponSlots & { id: string })[]) WEAPONS[w.id] = w;

interface SfxPreset {
  files: string[];
  volume?: number;
  pitch?: number;
  pitchJitter?: number;
  cooldown?: number;
}
const SFX = sfxTuning as unknown as { sampleBase: string; samples: Record<string, SfxPreset> };

/** Plays the game's own sfx presets (tuning/sfx.json) through the showcase's WebAudio helper. */
export function makeSfx(base: string): FeelSink['sfx'] {
  const last = new Map<string, number>();
  return (name, info) => {
    const p = SFX.samples[name];
    if (!p) return;
    const now = performance.now() / 1000;
    if (now - (last.get(name) ?? -9) < (p.cooldown ?? 0)) return;
    last.set(name, now);
    const file = p.files[Math.floor(Math.random() * p.files.length)]!;
    const pitch = (p.pitch ?? 1) * (info.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * (p.pitchJitter ?? 0));
    playOnce(`${base}${SFX.sampleBase}${file}`, (p.volume ?? 1) * (info.volume ?? 1), pitch).catch(() => {});
  };
}

/** How close a chasing actor stops to its target (m). */
const REACH = 1.5;

export interface Actor {
  id: string;
  body: Body;
  input: AIInput;
}

export interface PlayerOptions {
  /** every fixed step, after combat */
  onTick?(time: number): void;
  /** a script step with a `cue` fired */
  onCue?(cue: string, step: MomentStep): void;
  /** a loop (re)started: actors are spawned */
  onStart?(m: MomentEntry): void;
  /** the camera follows the player and the living actors within this many metres of them (default: everyone) */
  followRadius?: number;
}

export class MomentPlayer {
  readonly world = new PhysicsWorld();
  readonly look: RunRenderer;
  readonly game: Game;
  actors: Actor[] = [];
  current: MomentEntry | null = null;
  time = 0;
  slow = false;
  close = false;
  /** a stage env holds the camera on this point instead of following the fight */
  lockFocus: Vector3 | null = null;
  private acc = 0;
  private fired = 0;
  private spawned = 0;
  private readonly step: number;
  private readonly releases: { at: number; actor: Actor; button: Button }[] = [];
  private readonly moves: { until: number; actor: Actor }[] = [];
  private readonly chases: { until: number; actor: Actor }[] = [];
  private readonly focus = new Vector3();
  private readonly off: () => void;

  constructor(
    private readonly stage: Stage,
    private readonly opts: PlayerOptions = {},
  ) {
    const base = import.meta.env.BASE_URL;
    this.look = new RunRenderer(stage.scene, { screenCanvas: stage.renderer.domElement, sfx: makeSfx(base) });
    this.game = bootGame(this.look.feel);
    this.look.attach(this.game, this.world);
    this.look.camera = stage.iso.camera;
    this.step = 1 / this.game.store.content.config.fixedHz;
    stage.player.visible = false;
    this.off = stage.onFrame((realDt) => {
      if (!this.current) return;
      const dt = realDt * (this.slow ? 0.25 : 1);
      this.acc += dt;
      while (this.acc >= this.step) {
        this.tick();
        this.acc -= this.step;
        if (!this.current) return;
      }
      this.refocus();
      this.look.render(this.acc / this.step, dt);
      stage.iso.shakeOffset.copy(this.look.shakeOffset);
    });
  }

  get player(): Actor {
    return this.actors[0]!;
  }

  alive(a: Actor): boolean {
    return a.body.ch.get(HealthComponent).alive;
  }

  setClose(on: boolean): void {
    this.close = on;
    this.refocus();
  }

  private clear(): void {
    for (const ch of [...this.game.combat.characters]) this.game.combat.remove(ch);
    this.actors = [];
    this.releases.length = 0;
    this.moves.length = 0;
    this.chases.length = 0;
  }

  private spawnActor(id: string, def: CharacterDef, at: Vector3, ai: boolean, brain = false): Actor {
    const { store, registry, combat } = this.game;
    let body: Body;
    let input: AIInput;
    if (ai) {
      body = spawnGerm(def, store, registry, this.world, at, combat);
      input = body.input as AIInput;
      if (!brain) input.brain = null; // dummies stand still until the script moves them
    } else {
      input = new AIInput();
      body = spawnCharacter(def, store, registry, input, this.world, at, combat);
      combat.add(body.ch);
    }
    return { id, body, input };
  }

  private addTarget(t: MomentTarget, id: string): Actor | null {
    const { store } = this.game;
    const tdef = store.content.characters.get(t.who);
    if (!tdef) return null;
    const def = t.hp ? { ...tdef, stats: { ...tdef.stats, maxHp: t.hp } } : tdef;
    const a = this.spawnActor(id, def, new Vector3(t.x, 0, t.z), true, t.brain);
    this.actors.push(a);
    return a;
  }

  start(m: MomentEntry): void {
    this.clear();
    this.current = m;
    this.time = 0;
    this.acc = 0;
    this.fired = 0;
    this.spawned = 0;
    const { store } = this.game;
    const playerDef = store.content.characters.get('player')!;
    const weapon = WEAPONS[m.weapon ?? 'sword'];
    const def = { ...(weapon ? withLoadout(playerDef, weapon) : playerDef), stats: { ...playerDef.stats, ...(m.hp ? { maxHp: m.hp } : {}) } };
    this.actors.push(this.spawnActor('player', def, new Vector3(m.player?.x ?? 0, 0, m.player?.z ?? 0), false));
    if (m.hpNow !== undefined) this.player.body.ch.get(HealthComponent).hp = m.hpNow;
    m.targets.forEach((t, i) => this.addTarget(t, t.id ?? `g${i}`));
    // every dummy looks at the cell until it has something to do
    const p = this.player.body.rb.position;
    for (const a of this.actors.slice(1)) a.input.setAim(new Vector2(p.x - a.body.rb.position.x, p.z - a.body.rb.position.z));
    this.refocus();
    this.opts.onStart?.(m);
  }

  private aimOf(a: Actor, aim: Aim): Vector2 | null {
    const me = a.body.rb.position;
    if (Array.isArray(aim)) return new Vector2(aim[0], aim[1]);
    let goal: Vector3 | null = null;
    if (aim === 'player') goal = this.player.body.rb.position;
    else {
      let best = Infinity;
      for (const o of this.actors) {
        if (o === a || !this.alive(o)) continue;
        const d = o.body.rb.position.distanceTo(me);
        if (d < best) [best, goal] = [d, o.body.rb.position];
      }
    }
    return goal ? new Vector2(goal.x - me.x, goal.z - me.z) : null;
  }

  private fire(s: MomentStep): void {
    if (s.spawn) {
      const a = this.addTarget(s.spawn, s.spawn.id ?? `s${this.spawned++}`);
      if (a) {
        const p = this.player.body.rb.position;
        a.input.setAim(new Vector2(p.x - a.body.rb.position.x, p.z - a.body.rb.position.z));
      }
    }
    if (s.cue) this.opts.onCue?.(s.cue, s);
    if (!s.press && !s.move && !s.chase) return;
    const a = this.actors.find((x) => x.id === (s.actor ?? 'player'));
    if (!a || !this.alive(a)) return;
    if (s.aim) {
      const v = this.aimOf(a, s.aim);
      if (v) a.input.setAim(v);
    } else if (a.id === 'player') {
      const v = this.aimOf(a, 'target');
      if (v) a.input.setAim(v);
    }
    if (s.move) {
      a.input.setMove(new Vector2(s.move[0], s.move[1]));
      this.moves.push({ until: this.time + (s.moveFor ?? 0.3), actor: a });
    }
    if (s.chase) this.chases.push({ until: this.time + s.chase, actor: a });
    if (s.press) {
      if (s.hold) {
        a.input.press(s.press);
        this.releases.push({ at: this.time + s.hold, actor: a, button: s.press });
      } else a.input.tap(s.press);
    }
  }

  private tick(): void {
    const m = this.current!;
    this.time += this.step;
    while (this.fired < m.script.length && m.script[this.fired]!.t <= this.time) this.fire(m.script[this.fired++]!);
    for (let i = this.releases.length - 1; i >= 0; i--) {
      const r = this.releases[i]!;
      if (this.time >= r.at) {
        r.actor.input.release(r.button);
        this.releases.splice(i, 1);
      }
    }
    for (let i = this.moves.length - 1; i >= 0; i--) {
      const mv = this.moves[i]!;
      if (this.time >= mv.until) {
        mv.actor.input.setMove(new Vector2());
        this.moves.splice(i, 1);
      }
    }
    for (let i = this.chases.length - 1; i >= 0; i--) {
      const c = this.chases[i]!;
      const v = this.aimOf(c.actor, 'target');
      if (this.time >= c.until || !v) {
        c.actor.input.setMove(new Vector2());
        this.chases.splice(i, 1);
      } else {
        c.actor.input.setAim(v);
        c.actor.input.setMove(v.length() > REACH ? v.normalize() : new Vector2());
      }
    }
    this.game.combat.step(this.step);
    for (const ch of [...this.game.combat.characters]) stepCharacter(ch, this.step);
    this.opts.onTick?.(this.time);
    if (this.time >= m.loop) this.start(m);
  }

  /** Camera: the game's pulled-back view on the middle of the fight, or in close on the cell. */
  private refocus(): void {
    if (!this.actors.length) return;
    const p = this.player.body.rb.position;
    if (this.close) this.focus.set(p.x, 0.9, p.z);
    else if (this.lockFocus) this.focus.copy(this.lockFocus);
    else {
      const near = this.actors.filter((a) => a === this.player || (this.alive(a) && (this.opts.followRadius === undefined || a.body.rb.position.distanceTo(p) <= this.opts.followRadius)));
      this.focus.set(0, 0.9, 0);
      for (const a of near) this.focus.x += a.body.rb.position.x / near.length;
      for (const a of near) this.focus.z += a.body.rb.position.z / near.length;
    }
    this.stage.setView(this.close ? 'close' : 'game', this.focus, 0.9);
  }

  dispose(): void {
    this.off();
    this.clear();
    this.look.dispose();
    this.stage.iso.shakeOffset.set(0, 0, 0);
    this.stage.player.visible = true;
  }
}
