// Moments tab (kai): the REAL game plays a scripted fight on the stage: real characters, real skills, real models and
// animation, the real hit/telegraph/screen effects and sfx, looping. Nothing here is a stand-in: a moment is only data
// (who stands where, which button each actor presses when), see MomentEntry and `moments` in public/samples/showcase.json.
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
import type { Tab } from './tabs';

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
}

export interface MomentTarget {
  id?: string;
  /** a character id from data/characters */
  who: string;
  x: number;
  z: number;
  /** more or less hit points than the data says (a dummy that survives the whole combo) */
  hp?: number;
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
const SFX = (sfxTuning as unknown as { sampleBase: string; samples: Record<string, SfxPreset> });

/** Plays the game's own sfx presets (tuning/sfx.json) through the showcase's WebAudio helper. */
function makeSfx(base: string): FeelSink['sfx'] {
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

interface Actor {
  id: string;
  body: Body;
  input: AIInput;
}

export const momentsTab: Tab = {
  id: 'moments',
  label: 'Moments',
  mount(panel, stage, data) {
    const list = (data.moments as MomentEntry[]).filter((m) => m.targets && m.script);
    const base = import.meta.env.BASE_URL;
    const world = new PhysicsWorld();
    const look = new RunRenderer(stage.scene, { screenCanvas: stage.renderer.domElement, sfx: makeSfx(base) });
    const game: Game = bootGame(look.feel);
    look.attach(game, world);
    look.camera = stage.iso.camera;
    const { store, registry, combat } = game;
    const step = 1 / store.content.config.fixedHz;
    stage.player.visible = false;

    let current: MomentEntry | null = null;
    let actors: Actor[] = [];
    let time = 0;
    let acc = 0;
    let fired = 0;
    let slow = false;
    let close = false;
    const releases: { at: number; actor: Actor; button: Button }[] = [];
    const moves: { until: number; actor: Actor }[] = [];

    const clear = (): void => {
      for (const ch of [...combat.characters]) combat.remove(ch);
      actors = [];
      releases.length = 0;
      moves.length = 0;
    };

    const spawnActor = (id: string, def: CharacterDef, at: Vector3, ai: boolean): Actor => {
      let body: Body;
      let input: AIInput;
      if (ai) {
        body = spawnGerm(def, store, registry, world, at, combat);
        input = body.input as AIInput;
        input.brain = null; // dummies stand still until the script moves them
      } else {
        input = new AIInput();
        body = spawnCharacter(def, store, registry, input, world, at, combat);
        combat.add(body.ch);
      }
      return { id, body, input };
    };

    const start = (m: MomentEntry): void => {
      clear();
      current = m;
      time = 0;
      acc = 0;
      fired = 0;
      const playerDef = store.content.characters.get('player')!;
      const weapon = WEAPONS[m.weapon ?? 'sword'];
      const def = { ...(weapon ? withLoadout(playerDef, weapon) : playerDef), stats: { ...playerDef.stats, ...(m.hp ? { maxHp: m.hp } : {}) } };
      actors.push(spawnActor('player', def, new Vector3(m.player?.x ?? 0, 0, m.player?.z ?? 0), false));
      if (m.hpNow !== undefined) actors[0]!.body.ch.get(HealthComponent).hp = m.hpNow;
      m.targets.forEach((t, i) => {
        const tdef = store.content.characters.get(t.who);
        if (!tdef) return;
        const a = spawnActor(t.id ?? `g${i}`, t.hp ? { ...tdef, stats: { ...tdef.stats, maxHp: t.hp } } : tdef, new Vector3(t.x, 0, t.z), true);
        actors.push(a);
      });
      // every dummy looks at the cell until it has something to do
      const p = actors[0]!.body.rb.position;
      for (const a of actors.slice(1)) a.input.setAim(new Vector2(p.x - a.body.rb.position.x, p.z - a.body.rb.position.z));
      refocus();
    };

    const alive = (a: Actor): boolean => a.body.ch.get(HealthComponent).alive;
    const aimOf = (a: Actor, aim: Aim): Vector2 | null => {
      const me = a.body.rb.position;
      if (Array.isArray(aim)) return new Vector2(aim[0], aim[1]);
      let goal: Vector3 | null = null;
      if (aim === 'player') goal = actors[0]!.body.rb.position;
      else {
        let best = Infinity;
        for (const o of actors) {
          if (o === a || !alive(o)) continue;
          const d = o.body.rb.position.distanceTo(me);
          if (d < best) [best, goal] = [d, o.body.rb.position];
        }
      }
      return goal ? new Vector2(goal.x - me.x, goal.z - me.z) : null;
    };

    const fire = (s: MomentStep): void => {
      const a = actors.find((x) => x.id === (s.actor ?? 'player'));
      if (!a || !alive(a)) return;
      if (s.aim) {
        const v = aimOf(a, s.aim);
        if (v) a.input.setAim(v);
      } else if (a.id === 'player') {
        const v = aimOf(a, 'target');
        if (v) a.input.setAim(v);
      }
      if (s.move) {
        a.input.setMove(new Vector2(s.move[0], s.move[1]));
        moves.push({ until: time + (s.moveFor ?? 0.3), actor: a });
      }
      if (s.press) {
        if (s.hold) {
          a.input.press(s.press);
          releases.push({ at: time + s.hold, actor: a, button: s.press });
        } else a.input.tap(s.press);
      }
    };

    const tick = (): void => {
      const m = current!;
      time += step;
      while (fired < m.script.length && m.script[fired]!.t <= time) fire(m.script[fired++]!);
      for (let i = releases.length - 1; i >= 0; i--) {
        const r = releases[i]!;
        if (time >= r.at) {
          r.actor.input.release(r.button);
          releases.splice(i, 1);
        }
      }
      for (let i = moves.length - 1; i >= 0; i--) {
        const mv = moves[i]!;
        if (time >= mv.until) {
          mv.actor.input.setMove(new Vector2());
          moves.splice(i, 1);
        }
      }
      combat.step(step);
      for (const ch of [...combat.characters]) stepCharacter(ch, step);
      if (time >= m.loop) start(m);
    };

    // camera: the game's pulled-back view on the middle of the fight, or in close on the cell
    const focus = new Vector3();
    const refocus = (): void => {
      if (!actors.length) return;
      const p = actors[0]!.body.rb.position;
      if (close) focus.set(p.x, 0.9, p.z);
      else {
        focus.set(0, 0.9, 0);
        for (const a of actors) focus.x += a.body.rb.position.x / actors.length;
        for (const a of actors) focus.z += a.body.rb.position.z / actors.length;
      }
      stage.setView(close ? 'close' : 'game', focus, 0.9);
    };

    const off = stage.onFrame((realDt) => {
      if (!current) return;
      const dt = realDt * (slow ? 0.25 : 1);
      acc += dt;
      while (acc >= step) {
        tick();
        acc -= step;
        if (!current) return;
      }
      refocus();
      look.render(acc / step, dt);
      stage.iso.shakeOffset.copy(look.shakeOffset);
    });

    (window as unknown as { __moments: unknown }).__moments = { actors: () => actors, game, time: () => time };

    // --- UI ---
    const note = document.createElement('div');
    note.className = 'sc-note';
    note.textContent = 'The real game on loop: real characters, skills, animation, effects and sound. Pick a moment.';
    const bar = document.createElement('div');
    bar.className = 'sc-row';
    const mk = (label: string, on: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.textContent = label;
      b.onclick = on;
      return b;
    };
    const viewBtn = mk('Game cam', () => {
      close = !close;
      viewBtn.textContent = close ? 'Close-up' : 'Game cam';
      viewBtn.classList.toggle('on', close);
      refocus();
    });
    const slowBtn = mk('0.25x', () => {
      slow = !slow;
      slowBtn.classList.toggle('on', slow);
    });
    const replay = mk('Replay', () => current && start(current));
    bar.append(viewBtn, slowBtn, replay);
    const sticky = document.createElement('div');
    sticky.className = 'sc-sticky';
    sticky.append(note, bar);
    panel.append(sticky);

    let group = '';
    let grid: HTMLElement | null = null;
    const buttons = new Map<string, HTMLButtonElement>();
    for (const m of list) {
      if ((m.group ?? '') !== group || !grid) {
        group = m.group ?? '';
        const h = document.createElement('div');
        h.className = 'sc-h';
        h.textContent = group;
        grid = document.createElement('div');
        grid.className = 'sc-sfx';
        panel.append(h, grid);
      }
      const b = document.createElement('button');
      b.className = 'sc-btn';
      b.innerHTML = `${m.name}<small>${m.note ?? ''}</small>`;
      b.onclick = () => {
        buttons.forEach((x, id) => x.classList.toggle('on', id === m.id));
        start(m);
      };
      buttons.set(m.id, b);
      grid.append(b);
    }
    if (!list.length) panel.append(Object.assign(document.createElement('div'), { className: 'sc-coming', textContent: 'Moments: coming' }));
    else buttons.get(list[0]!.id)?.click();

    return () => {
      off();
      clear();
      look.dispose();
      stage.iso.shakeOffset.set(0, 0, 0);
      stage.player.visible = true;
    };
  },
};
