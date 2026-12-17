// Movement numbers come from the character file (data/characters/*.json `stats`
// and `model`). Only moveSpeed is required; the rest default here.

export interface MovementStats {
  moveSpeed: number;
  /** Units/s² toward the move goal. */
  accel: number;
  /** Units/s² toward zero (or a slower goal). */
  decel: number;
  /** 0..1 multiplier on accel/decel while airborne. */
  airControl: number;
  /** Rad/s the body turns toward its face target. */
  turnRate: number;
  gravity: number;
  /** Gravity multiplier while falling. */
  fallGravityMul: number;
  /** `grounded` stays on this long after walking off a ledge. */
  coyoteTime: number;
  maxFallSpeed: number;
  /** A knockback shove lasts this long (s): quick, inside the hit flash. */
  knockTime: number;
  /** Metres shoved per point of a hit's `knockback` (heavy bodies lower). */
  knockScale: number;
  radius: number;
  height: number;
}

export const DEFAULT_STATS: MovementStats = {
  moveSpeed: 6,
  accel: 60,
  decel: 50,
  airControl: 0.6,
  turnRate: 20,
  gravity: 30,
  fallGravityMul: 1.6,
  coyoteTime: 0.08,
  maxFallSpeed: 40,
  knockTime: 0.1,
  knockScale: 0.12,
  radius: 0.5,
  height: 1,
};

interface CharacterDefLike {
  stats?: Record<string, unknown>;
  model?: { radius?: number };
}

export function movementStats(def: CharacterDefLike): MovementStats {
  const s = def.stats ?? {};
  const num = (k: keyof MovementStats): number => {
    const v = s[k];
    return typeof v === 'number' ? v : DEFAULT_STATS[k];
  };
  const size = typeof s.size === 'number' ? s.size : 1;
  const radius = (def.model?.radius ?? DEFAULT_STATS.radius) * size;
  return {
    moveSpeed: num('moveSpeed'),
    accel: num('accel'),
    decel: num('decel'),
    airControl: num('airControl'),
    turnRate: num('turnRate'),
    gravity: num('gravity'),
    fallGravityMul: num('fallGravityMul'),
    coyoteTime: num('coyoteTime'),
    maxFallSpeed: num('maxFallSpeed'),
    knockTime: num('knockTime'),
    knockScale: num('knockScale'),
    radius,
    height: radius * 2,
  };
}
