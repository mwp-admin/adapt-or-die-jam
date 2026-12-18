import { Component, type Character } from '../../core';

export interface DamageInfo {
  /** who dealt it (null for environment / self damage) */
  source: Character | null;
  /** unit XZ direction the hit travelled, for reactions and knockback */
  dir: { x: number; z: number };
  tags: readonly string[];
  /** false: the hit did not beat the target's poise, so no stagger (Reactions skips `damaged`) */
  stagger?: boolean;
  /** how hard the skill meant it to land (cue map row); the hit look follows it */
  weight?: 'light' | 'heavy' | 'finisher' | 'boss';
}

/**
 * The damage multiplier for a hit's tags: the largest `resist` entry among the tags (a weakness beats a resistance when
 * a hit carries both), 1 when none match.
 */
export function resistMul(resist: Readonly<Record<string, number>>, tags: readonly string[]): number {
  let mul: number | null = null;
  for (const t of tags) {
    const m = resist[t];
    if (m !== undefined && (mul === null || m > mul)) mul = m;
  }
  return mul ?? 1;
}

declare module '../../core/character' {
  interface CharacterEvents {
    damaged: { amount: number; hp: number; /** the resist multiplier this hit met (absent = 1) */ mul?: number } & DamageInfo;
    death: { source: Character | null };
  }
}

/** HP + team. Reactions (hurt/stagger/die) are rex's layer; this only reports through events. */
export class HealthComponent extends Component {
  hp: number;
  /** Hits with knockback at or below this neither stagger nor push (big germs). 0 = every hit staggers. */
  poise = 0;
  /** Damage multiplier per attacking tag (character `resist`); self damage ignores it. */
  resist: Readonly<Record<string, number>> = {};

  constructor(
    readonly team: string,
    public maxHp: number,
  ) {
    super();
    this.hp = maxHp;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  /** Tougher (or weaker) from now on: scales max HP and refills (wave scaling at spawn). */
  scaleMax(mul: number): void {
    this.maxHp = Math.round(this.maxHp * mul);
    this.hp = this.maxHp;
  }

  /** Full health again (run restart). Does not touch the death reaction: see `Reactions.revive`. */
  revive(): void {
    this.hp = this.maxHp;
  }

  /** Returns the damage actually dealt (0 when already dead). */
  damage(amount: number, info: DamageInfo): number {
    if (!this.alive || amount <= 0) return 0;
    // `god` (debug god mode) blocks everything. `invulnerable` (i-frames, slam armor) and `underground` (a burrower beneath the floor) block hits, but `self` damage is a
    // cost you pay (curse drawbacks), not a hit, so it gets through.
    if (this.ch.tags.has('god')) return 0;
    if ((this.ch.tags.has('invulnerable') || this.ch.tags.has('underground')) && !info.tags.includes('self')) return 0;
    const mul = info.tags.includes('self') ? 1 : resistMul(this.resist, info.tags);
    if (mul <= 0) return 0;
    const dealt = Math.min(amount * mul, this.hp);
    this.hp -= dealt;
    this.ch.events.emit('damaged', { amount: dealt, hp: this.hp, mul, ...info });
    if (!this.alive) this.ch.events.emit('death', { source: info.source });
    return dealt;
  }
}
