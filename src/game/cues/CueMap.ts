import type { Character } from '../../core';
import type { CueActionDef, CueEventName, CueRuleDef, CueWeightName } from '../../core/content/schema';
import { HitstopComponent } from '../combat/HitstopComponent';
import { type ShapeSpec, telegraphShape } from '../render/Telegraph';

/**
 * What happened, said once: an attack landed, a germ died, the cell dashed. Skills and the engine emit cues; they never name a
 * look, a sound or a shake. data/tuning/cues.json turns a cue into all three (`resolveCue`), so a new skill is data only.
 */
export interface Cue {
  event: CueEventName;
  /** how big it is; left out, a `light`/`heavy`/`finisher`/`boss` tag on the cue decides, else `light` */
  weight?: CueWeightName;
  /** the skill's tags plus the effect type (`sword`, `spear`, `slam`, `aoe`...); a rule matches when it names a subset */
  tags?: readonly string[];
  /** the attack's real hit area, the same shape language as a Telegraph (arc | circle | ring | rect) */
  shape?: ShapeSpec;
  at: { x: number; y: number; z: number };
  /** facing, radians about Y (+Z = 0) */
  yaw?: number;
  /** the way the blow travelled */
  dir?: { x: number; z: number };
  color?: string;
  /** a skill's own strike look (smear.json name): wins over the rule's `smear` (alternating left/right swings, spins) */
  look?: string;
  /** scales shake, hitstop and volume (a charged attack says > 1); default 1 */
  power?: number;
  source?: Character;
  target?: Character;
}

const WEIGHTS: readonly CueWeightName[] = ['light', 'heavy', 'finisher', 'boss'];

/** The heaviest weight word among `tags`, if there is one (a skill says `heavy` or `finisher` as a plain tag). */
export function weightTag(tags: readonly string[] | undefined): CueWeightName | undefined {
  let best = -1;
  for (const t of tags ?? []) best = Math.max(best, WEIGHTS.indexOf(t as CueWeightName));
  return best < 0 ? undefined : WEIGHTS[best];
}

/** The cue's weight: named, else a weight word among its tags (the heaviest wins), else light. */
export function weightOf(cue: Pick<Cue, 'weight' | 'tags'>): CueWeightName {
  return cue.weight ?? weightTag(cue.tags) ?? 'light';
}

/**
 * The rule that decides this cue: every rule whose event matches, whose tags are all on the cue and whose weight (if it names one)
 * is the cue's. The most specific wins (more tags, then a named weight); on a tie the later rule wins, so overrides go last.
 */
export function resolveCue(rules: readonly CueRuleDef[], cue: Pick<Cue, 'event' | 'weight' | 'tags'>): CueRuleDef | undefined {
  const weight = weightOf(cue);
  let best: CueRuleDef | undefined;
  let bestScore = -1;
  for (const r of rules) {
    const w = r.when;
    if (w.event !== cue.event) continue;
    if (w.weight && w.weight !== weight) continue;
    if (w.tags && !w.tags.every((t) => cue.tags?.includes(t))) continue;
    const score = (w.tags?.length ?? 0) * 2 + (w.weight ? 1 : 0);
    if (score >= bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/** Where cues go: the renderer in the game, a recorder in tests, the showcase's stage in the Moments tab. */
export interface CueSinks {
  /** a strike look (smear.json name or the flat wedge) at `at` with the strike's radius, arc (degrees) and yaw */
  smear(style: string, at: { x: number; y: number; z: number }, info: { radius: number; arc: number; yaw: number; color?: string }): void;
  emit(recipe: string, at: { x: number; y: number; z: number }, o?: { dir?: { x: number; z: number }; color?: string; scale?: number }): void;
  fx(name: string, ch: Character, info: { duration?: number; color?: string }): void;
  sfx(name: string, o: { pitch?: number; volume?: number }): void;
  shake(amount: number): void;
  /** where a character stands, for `emit` at `source`/`target`; null falls back to the cue's point */
  where?(ch: Character): { x: number; y: number; z: number } | null;
}

/** Reads the cue map from data (every call, so hot reload shows) and plays the winning rule through the sinks. */
export class CuePlayer {
  constructor(
    private readonly rules: () => readonly CueRuleDef[],
    private readonly sinks: CueSinks,
  ) {}

  /** Play a cue; returns the rule that decided it (undefined = no rule, nothing played). */
  play(cue: Cue): CueRuleDef | undefined {
    const rule = resolveCue(this.rules(), cue);
    if (!rule) return undefined;
    const power = cue.power ?? 1;
    for (const a of rule.do) this.run(a, cue, power);
    return rule;
  }

  private run(a: CueActionDef, cue: Cue, power: number): void {
    const s = this.sinks;
    if ('smear' in a) {
      const shape = telegraphShape(cue.shape ?? {});
      const radius = shape.kind === 'ring' ? shape.outer : shape.kind === 'rect' ? shape.length : shape.radius;
      const arc = shape.kind === 'arc' ? (shape.angle * 180) / Math.PI : shape.kind === 'rect' ? 0 : 360;
      s.smear(cue.look ?? a.smear, cue.at, { radius, arc, yaw: cue.yaw ?? 0, color: cue.color });
    } else if ('emit' in a) {
      const ch = a.at === 'target' ? cue.target : a.at === 'source' ? cue.source : undefined;
      const at = (ch && s.where?.(ch)) || cue.at;
      s.emit(a.emit, at, { dir: a.aim === false ? undefined : cue.dir, color: cue.color, scale: a.scale });
    } else if ('fx' in a) {
      const ch = a.on === 'target' ? cue.target : cue.source;
      if (ch) s.fx(a.fx, ch, { duration: a.duration, color: cue.color });
    } else if ('sfx' in a) {
      s.sfx(a.sfx, { pitch: a.pitch, volume: a.volume === undefined ? (power === 1 ? undefined : power) : a.volume * power });
    } else if ('shake' in a) {
      s.shake(a.shake * power);
    } else if ('hitstop' in a) {
      const t = a.hitstop * power;
      cue.source?.find(HitstopComponent)?.freeze(t);
      cue.target?.find(HitstopComponent)?.freeze(t);
    }
  }
}
