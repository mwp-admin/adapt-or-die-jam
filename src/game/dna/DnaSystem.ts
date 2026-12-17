// DNA economy: drops on the floor, magnet + pickup, and the meter that earns the "pick 1 of 3" (the offer itself is meta/dna.ts).
// Pure (no three, no DOM): main.ts feeds it positions and shows the result. All numbers
// come from tuning/dna.json, read through a getter so hot reload applies.
import type { Character, CharacterDef, Tuning, Vec3 } from '../../core';

export type DnaTuning = Tuning['dna'];

export interface DnaDrop extends Vec3 {
  value: number;
  /** what eating it teaches the cell (the germ's `dnaTags`) */
  tags?: readonly string[];
  /** the germ it came from, for the "fed by" line */
  source?: string;
  /** the germ's body colour, so the orb shows what it is made of */
  color?: string;
}

export interface FedBy {
  tag: string;
  /** germs that fed the tag, most first */
  sources: { id: string; count: number }[];
}

export class DnaSystem {
  readonly drops: DnaDrop[] = [];
  /** DNA toward the next pick */
  dna = 0;
  /** picks already earned (0 = none yet) */
  level = 0;
  /** picks earned but not chosen yet */
  pending = 0;
  /** total collected, for the HUD / retro */
  collected = 0;
  /** DNA eaten this run per tag: "you become what you eat" */
  readonly tally = new Map<string, number>();
  private readonly fed = new Map<string, Map<string, number>>();
  private calm = 0;
  /** after a room clear every drop flies to the player, whatever the distance */
  vacuum = false;

  constructor(
    private tuning: () => DnaTuning,
    private random: () => number = Math.random,
  ) {}

  /** DNA needed for the next pick. */
  get threshold(): number {
    const t = this.tuning();
    return Math.max(1, Math.round(t.firstPick * t.growth ** this.level));
  }

  /** New run: no drops, no progress. */
  reset(): void {
    this.drops.length = 0;
    this.dna = this.level = this.pending = this.collected = 0;
    this.tally.clear();
    this.fed.clear();
    this.calm = 0;
    this.vacuum = false;
  }

  /** Share of all eaten DNA tags that is `tag` (0 before anything was eaten). */
  share(tag: string): number {
    let total = 0;
    for (const v of this.tally.values()) total += v;
    return total > 0 ? (this.tally.get(tag) ?? 0) / total : 0;
  }

  /** Offer weight of something with these tags: 1 + (share of the eaten DNA it matches) x weightBoost. */
  weightOf(tags: readonly string[]): number {
    let share = 0;
    for (const t of new Set(tags)) share += this.share(t);
    return 1 + Math.min(1, share) * this.tuning().weightBoost;
  }

  /** The eaten tag that boosts something with these tags the most, and who fed it. Null when nothing matches. */
  fedBy(tags: readonly string[]): FedBy | null {
    let best: string | null = null;
    for (const t of new Set(tags)) if ((this.tally.get(t) ?? 0) > (best === null ? 0 : this.tally.get(best)!)) best = t;
    if (best === null) return null;
    const sources = [...(this.fed.get(best) ?? [])].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
    return { tag: best, sources };
  }

  /** "fed by: shelled x3, brute x1" for an option the eaten DNA favours; null otherwise. */
  fedText(tags: readonly string[], max = 2): string | null {
    const f = this.fedBy(tags);
    if (!f) return null;
    const who = f.sources.slice(0, max).map((s) => `${s.id} ×${s.count}`).join(', ') || f.tag;
    return `${this.tuning().offer.fedLabel}: ${who}`;
  }

  private eat(d: DnaDrop): void {
    for (const t of d.tags ?? []) {
      this.tally.set(t, (this.tally.get(t) ?? 0) + d.value);
      if (!d.source) continue;
      const by = this.fed.get(t) ?? new Map<string, number>();
      by.set(d.source, (by.get(d.source) ?? 0) + 1);
      this.fed.set(t, by);
    }
  }

  /** Whether a pick may open now: not while a death skill is still playing (`dying`), and `offer.afterDeath` seconds after the last one. Call once per step. */
  offerReady(dt: number, dying: boolean): boolean {
    this.calm = dying ? this.tuning().offer.afterDeath : Math.max(0, this.calm - dt);
    return !dying && this.calm <= 0;
  }

  get fill(): number {
    return Math.min(1, this.dna / this.threshold);
  }

  drop(at: Vec3, value: number, tags: readonly string[] = [], source?: string, color?: string): void {
    if (value > 0) this.drops.push({ x: at.x, y: at.y, z: at.z, value, tags, ...(source ? { source } : {}), ...(color ? { color } : {}) });
  }

  /** Magnets drops toward `to` and collects the ones that reach it. Returns the DNA picked up this step. */
  step(dt: number, to: Vec3): number {
    const t = this.tuning();
    let got = 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      const dx = to.x - d.x;
      const dy = to.y - d.y;
      const dz = to.z - d.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= t.pickupRadius) {
        got += d.value;
        this.eat(d);
        this.drops.splice(i, 1);
      } else if (this.vacuum || dist <= t.magnetRadius) {
        const move = Math.min(dist, t.magnetSpeed * dt);
        d.x += (dx / dist) * move;
        d.y += (dy / dist) * move;
        d.z += (dz / dist) * move;
      }
    }
    if (got > 0) this.add(got);
    return got;
  }

  /** Adds DNA; every full meter earns one pick (leftover carries over). */
  add(amount: number): void {
    this.collected += amount;
    this.dna += amount;
    while (this.dna >= this.threshold) {
      this.dna -= this.threshold;
      this.level++;
      this.pending++;
    }
  }

  /** Picks actually taken: the earned ones minus those still waiting. */
  get taken(): number {
    return this.level - this.pending;
  }

  /** The run is over: an offer nobody will pick no longer counts. */
  dropPending(): void {
    this.level -= this.pending;
    this.pending = 0;
  }

  /** Spends one earned pick. False if there was none. */
  consume(): boolean {
    if (this.pending <= 0) return false;
    this.pending--;
    return true;
  }
}

/** Germs (any team but the player's) leave `def.dna` where they die. Returns the unsubscribe. */
export function dropOnDeath(dna: DnaSystem, ch: Character, def: Pick<CharacterDef, 'id' | 'team' | 'dna' | 'dnaTags'> & { model?: { color: string } }, position: () => Vec3): () => void {
  return ch.events.on('death', () => {
    if (def.team === 'player' || def.dna <= 0) return;
    const p = position();
    dna.drop({ x: p.x, y: p.y + 0.4, z: p.z }, def.dna, def.dnaTags, def.id); // always the one DNA colour: the player tells DNA from loot at a glance
  });
}
