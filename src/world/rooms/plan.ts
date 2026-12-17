import type { BiomeDef } from './schema';

/** The room ids a run visits, in order: `rooms` combat rooms from the biome's list (cycled), then its boss room. */
export function planRun(biome: BiomeDef, rooms: number): string[] {
  const plan: string[] = [];
  for (let i = 0; i < rooms; i++) plan.push(biome.rooms[i % biome.rooms.length]!);
  plan.push(biome.bossRoom);
  return plan;
}

/** Pick which spawn points a visit uses: `enemyCount` of them, chosen by `rand` (0..1), original order kept. */
export function pickSpawns<T>(points: readonly T[], count: readonly [number, number] | undefined, rand: () => number): T[] {
  if (!count) return [...points];
  const n = Math.min(points.length, count[0] + Math.floor(rand() * (count[1] - count[0] + 1)));
  const idx = points.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx.slice(0, n).sort((a, b) => a - b).map((i) => points[i]!);
}

/** Where a run is in its room list. The scene asks it what to load next; it knows nothing about Three.js. */
export class RunFlow {
  private i = 0;

  constructor(readonly plan: readonly string[]) {
    if (plan.length === 0) throw new Error('a run needs at least one room');
  }

  get index(): number {
    return this.i;
  }
  get roomId(): string {
    return this.plan[this.i]!;
  }
  get isBoss(): boolean {
    return this.i === this.plan.length - 1;
  }

  /** Move to the next room. Returns false (and stays put) after the boss room: the run is won. */
  advance(): boolean {
    if (this.isBoss) return false;
    this.i++;
    return true;
  }
}
