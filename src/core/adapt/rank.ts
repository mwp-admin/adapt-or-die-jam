// Per-rank arrays ([0.3, 0.4, 0.5]) become plain numbers for the owner's rank.
// Expression strings stay as they are: they are evaluated when the thing spawns.

/** Deep: arrays of numbers pick by rank (1-based, clamped); everything else is copied. */
export function resolveRank<T>(value: T, rank: number): T {
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every((x) => typeof x === 'number')) {
      return value[Math.min(Math.max(Math.floor(rank), 1), value.length) - 1] as T;
    }
    return value.map((v) => resolveRank(v, rank)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveRank(v, rank)])) as T;
  }
  return value;
}
