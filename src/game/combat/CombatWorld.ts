import type { Character, Vec3, WorldQueries } from '../../core';
import { InputComponent } from '../input/Input';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { HealthComponent } from './HealthComponent';
import { Transients } from './Transients';
import type { CuesTuning } from '../../core/content/schema';
import { type Cue, freeze, resolveCue } from './cues';
import { shapeRadius } from './geometry';

/** Look-and-feel sinks. The renderer plugs in; tests record. */
export interface FeelSink {
  shake(amount: number): void;
  /** A strike's shape on the floor (arcs, spins, shockwaves). */
  vfx(name: string, at: { x: number; y: number; z: number }, info: { radius: number; arc: number; yaw: number; color?: string; shape?: string; length?: number; width?: number; inner?: number; outer?: number; weight?: string }): void;
  /** A named look on a character (flash_white, pop, streak...); skills pick the name and duration. */
  fx(name: string, ch: Character, info: { duration?: number; color?: string; radius?: number; arc?: number; width?: number; length?: number; inner?: number; outer?: number; shape?: string }): void;
  /** A sound preset from tuning/sfx.json; `pitch` and `volume` scale it. */
  sfx(name: string, info: { pitch?: number; volume?: number }): void;
}

/** Who is in the fight, plus the feel sinks effects write to. */
export class CombatWorld implements WorldQueries {
  readonly characters = new Set<Character>();

  /** Projectiles, hitboxes, rings, lobs and zones in play. Call `step` once per fixed tick. */
  readonly transients = new Transients(
    (owner) => this.enemiesOf(owner),
    (name) => this.feel.sfx(name, {}),
    () => this.characters,
    () => this,
  );

  /** Puts a germ into the world (physics, renderer); set by whoever hosts the fight. Lets skills call for adds (`summon`). */
  summoner?: (who: string, x: number, z: number) => Character | null;

  /** data/tuning/cues.json, set by `bootGame`; without it cues only draw the skill's own look. */
  cues?: CuesTuning;

  constructor(readonly feel: FeelSink) {}

  /**
   * A skill says what happened (`swing`, `hit`, `kill`, `land`...) and the cue map turns it into the look, sound and
   * camera. `skipFeel`: the skill carries its own sound/shake/hitstop (an `onHit` list), so only the look is drawn.
   */
  cue(cue: Cue, who: { owner: Character; victim?: Character }, skipFeel = false): void {
    const r = this.cues ? resolveCue(this.cues.rules, cue) : {};
    const name = cue.vfx ?? r.vfx;
    const s = cue.shape;
    if (name) {
      const info = { radius: shapeRadius(s), arc: s.kind === 'arc' ? s.arc : 360, yaw: cue.yaw, color: cue.color, shape: s.kind, weight: cue.weight };
      if (s.kind === 'rect') Object.assign(info, { length: s.length, width: s.width });
      if (s.kind === 'ring') Object.assign(info, { inner: s.inner, outer: s.outer });
      this.feel.vfx(name, cue.pos, info);
    }
    if (skipFeel) return;
    if (r.sfx) this.feel.sfx(r.sfx, { pitch: r.pitch });
    if (r.shake) this.feel.shake(r.shake);
    if (r.hitstop) freeze(r.hitstop, who.owner, who.victim);
  }

  step(dt: number): void {
    this.transients.step(dt);
  }

  add(ch: Character): void {
    this.characters.add(ch);
  }

  remove(ch: Character): void {
    this.characters.delete(ch);
  }

  /** Living characters on a different team than `owner`. */
  enemiesOf(owner: Character): Character[] {
    const team = owner.find(HealthComponent)?.team;
    const out: Character[] = [];
    for (const c of this.characters) {
      const h = c.find(HealthComponent);
      if (c !== owner && h?.alive && h.team !== team) out.push(c);
    }
    return out;
  }

  /** Every living character but `owner`, whatever the team (blasts hit friends too). */
  othersOf(owner: Character): Character[] {
    const out: Character[] = [];
    for (const c of this.characters) if (c !== owner && c.find(HealthComponent)?.alive) out.push(c);
    return out;
  }

  // ---- WorldQueries: what adaptation procs ask ----

  position(ch: Character): Vec3 {
    const p = ch.get(RigidbodyComponent).position;
    return { x: p.x, y: p.y, z: p.z };
  }

  aim(ch: Character): Vec3 {
    const a = ch.get(InputComponent).axis('aim');
    return { x: a.x, y: 0, z: a.y };
  }

  facing(ch: Character): Vec3 {
    const f = ch.get(MoverComponent).facing;
    return { x: f.x, y: 0, z: f.y };
  }

  nearestEnemy(ch: Character, from: Vec3, exclude?: Character): { ch: Character; pos: Vec3 } | null {
    let best: { ch: Character; pos: Vec3 } | null = null;
    let bestD = Infinity;
    for (const e of this.enemiesOf(ch)) {
      if (e === exclude) continue;
      const pos = this.position(e);
      const d = Math.hypot(pos.x - from.x, pos.z - from.z);
      if (d < bestD) {
        bestD = d;
        best = { ch: e, pos };
      }
    }
    return best;
  }
}
