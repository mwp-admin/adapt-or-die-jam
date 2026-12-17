// The run's resource haul as floor drops. The incursion's loot table is rolled once per run (the budget); each combat room gets an
// even share, each kill of a planned germ drops a slice of it, and whatever a room did not drop by the time it is cleared is released
// at the clear. So a won run always pays the rolled budget, and the player sees it fall out of the germs instead of a summary line.
import type { CostDef, Rng } from '../../meta';
import { spreadLoot } from '../../meta/town';
import type { Vec3 } from '../../core';

export interface LootDrop extends Vec3 {
  /** resource id -> amount */
  loot: CostDef;
  /** the colour of its main resource (the orb's tint) */
  color?: string;
}

export interface LootTuning {
  magnetRadius: number;
  magnetSpeed: number;
  pickupRadius: number;
}

export class RunLoot {
  /** drops lying on the floor */
  readonly drops: LootDrop[] = [];
  /** resources the player has picked up this run */
  readonly haul: CostDef = {};
  private left: CostDef;
  private roomsLeft: number;
  private slices: CostDef[] = [];
  private next = 0;
  /** true after a room clear: every drop flies to the player, whatever the distance */
  vacuum = false;

  constructor(
    budget: CostDef,
    combatRooms: number,
    private readonly rng: Rng = Math.random,
    /** resource id -> colour */
    private readonly colors: Readonly<Record<string, string>> = {},
  ) {
    this.left = { ...budget };
    this.roomsLeft = Math.max(1, combatRooms);
  }

  /** A combat room starts with `kills` germs planned: its share of what is left is split into that many slices. */
  startRoom(kills: number): void {
    this.vacuum = false;
    this.next = 0;
    const share: CostDef = {};
    for (const [r, n] of Object.entries(this.left)) {
      const part = this.roomsLeft <= 1 ? n : Math.floor(n / this.roomsLeft);
      if (part > 0) share[r] = part;
      this.left[r] = n - part;
    }
    this.roomsLeft = Math.max(1, this.roomsLeft - 1);
    this.slices = spreadLoot(share, Math.max(1, kills), this.rng) // a room with no planned kills still pays: all of it at the clear;
  }

  /** A planned germ died at `at`: its slice lands on the floor. Kills past the plan (summons) drop nothing. */
  kill(at: Vec3): void {
    const s = this.slices[this.next++];
    if (s && Object.keys(s).length) this.put(at, s);
  }

  /** The room is cleared: release the slices nobody earned (killed-off or despawned germs) at `at`, and vacuum everything up. */
  clear(at: Vec3): void {
    const rest: CostDef = {};
    for (const s of this.slices.slice(this.next)) for (const [r, n] of Object.entries(s)) rest[r] = (rest[r] ?? 0) + n;
    this.slices = [];
    if (Object.keys(rest).length) this.put(at, rest);
    this.vacuum = true;
  }

  private put(at: Vec3, loot: CostDef): void {
    const color = this.colors[RunLoot.main({ ...at, loot })];
    this.drops.push({ x: at.x, y: at.y + 0.3, z: at.z, loot, ...(color ? { color } : {}) });
  }

  /** Magnet the drops toward `to`, collect the ones that reach it. Returns what was picked up this step. */
  step(dt: number, to: Vec3, t: LootTuning): CostDef {
    const got: CostDef = {};
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      const dx = to.x - d.x;
      const dy = to.y - d.y;
      const dz = to.z - d.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= t.pickupRadius) {
        for (const [r, n] of Object.entries(d.loot)) {
          got[r] = (got[r] ?? 0) + n;
          this.haul[r] = (this.haul[r] ?? 0) + n;
        }
        this.drops.splice(i, 1);
      } else if (this.vacuum || dist <= t.magnetRadius) {
        const move = Math.min(dist, t.magnetSpeed * dt);
        d.x += (dx / dist) * move;
        d.y += (dy / dist) * move;
        d.z += (dz / dist) * move;
      }
    }
    return got;
  }

  /** The drop's colour is the colour of its biggest resource. */
  static main(d: LootDrop): string {
    let best = '';
    let n = -1;
    for (const [r, v] of Object.entries(d.loot)) if (v > n) [best, n] = [r, v];
    return best;
  }
}
