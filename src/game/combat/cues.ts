import type { Character } from '../../core';
import type { CueRule, CuesTuning } from '../../core/content/schema';
import { HitstopComponent } from './HitstopComponent';
import type { AttackShape } from './geometry';

/** How hard an event lands. Picks the row of the cue map; the same words as data/tuning/impact.json tiers. */
export type CueWeight = 'light' | 'heavy' | 'finisher' | 'boss';
export const CUE_WEIGHTS: readonly CueWeight[] = ['light', 'heavy', 'finisher', 'boss'];
/** Moments a skill can announce (FX_SYSTEM.md). */
export type CueEvent = CueRule['event'];

/** What a skill says happened: the cue map turns it into VFX + SFX + camera. */
export interface Cue {
  event: CueEvent;
  /** the skill's tags plus the owner's team, so a rule can say "sword + slam" or "player" */
  tags: readonly string[];
  weight: CueWeight;
  shape: AttackShape;
  pos: { x: number; y: number; z: number };
  /** facing, radians about +Y */
  yaw: number;
  color?: string;
  /** the skill's own look name, when it names one; beats the map's */
  vfx?: string;
}

/** What a cue turns into. Each channel is filled by the most specific rule that sets it. */
export interface CueResult {
  vfx?: string;
  sfx?: string;
  pitch?: number;
  shake?: number;
  hitstop?: number;
}

const CHANNELS = ['vfx', 'sfx', 'pitch', 'shake', 'hitstop'] as const;

/** Every matching rule contributes; per channel the rule with the most conditions (tags, then weight) wins, later rules break ties. */
export function resolveCue(rules: readonly CueRule[], cue: Pick<Cue, 'event' | 'tags' | 'weight'>): CueResult {
  const out: CueResult = {};
  const rank: Record<string, number> = {};
  for (const r of rules) {
    if (r.event !== cue.event) continue;
    if (r.weight && r.weight !== cue.weight) continue;
    if (r.tags && !r.tags.every((t) => cue.tags.includes(t))) continue;
    const score = (r.tags?.length ?? 0) * 2 + (r.weight ? 1 : 0);
    for (const k of CHANNELS) {
      if (r[k] === undefined || score < (rank[k] ?? -1)) continue;
      (out as Record<string, unknown>)[k] = r[k];
      rank[k] = score;
    }
  }
  return out;
}

/** A skill's weight: what it names, else by damage. */
export function weightFor(named: string | undefined, damage: number, look: Pick<CuesTuning, 'heavyAt' | 'finisherAt'> | undefined): CueWeight {
  if (named && (CUE_WEIGHTS as readonly string[]).includes(named)) return named as CueWeight;
  if (!look) return 'light';
  return damage >= look.finisherAt ? 'finisher' : damage >= look.heavyAt ? 'heavy' : 'light';
}

/** Freeze the fighters a cue involves for `time` seconds. */
export function freeze(time: number, ...who: (Character | undefined)[]): void {
  for (const c of who) c?.find(HitstopComponent)?.freeze(time);
}
