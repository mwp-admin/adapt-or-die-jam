// Room extras: floor hazards and breakable chests. Pure logic, no meshes; RoomRuntime owns one of each.
import type { Box } from '../../scenes/collide';
import type { ChestDef, HazardDef } from './schema';

/** Anything a hazard can hurt: the player, later germs. `radius` is its footprint on the floor. */
export interface Target {
  id: string;
  x: number;
  z: number;
  radius: number;
}

export interface HazardHit {
  hazard: HazardDef;
  target: string;
  damage: number;
}

/** Damage zones. A target takes `damage` the moment it steps in, then again every `interval` seconds while it stays. */
export class HazardField {
  /** seconds until a (hazard, target) pair may hurt again; absent = not standing in it */
  private cooldown = new Map<string, number>();

  constructor(readonly hazards: readonly HazardDef[]) {}

  step(dt: number, targets: readonly Target[]): HazardHit[] {
    const hits: HazardHit[] = [];
    const touching = new Set<string>();
    for (const h of this.hazards) {
      if (h.damage <= 0) continue; // gusts and mucus act through fieldAt
      for (const t of targets) {
        if (Math.abs(t.x - h.x) > h.w / 2 + t.radius || Math.abs(t.z - h.z) > h.d / 2 + t.radius) continue;
        const key = `${h.id}|${t.id}`;
        touching.add(key);
        const left = (this.cooldown.get(key) ?? 0) - dt;
        if (left <= 0) {
          hits.push({ hazard: h, target: t.id, damage: h.damage });
          this.cooldown.set(key, h.interval);
        } else this.cooldown.set(key, left);
      }
    }
    for (const key of [...this.cooldown.keys()]) if (!touching.has(key)) this.cooldown.delete(key);
    return hits;
  }

  /** What the floor does to something standing at (x, z): a gust's push (m/s, summed) and the worst traction (1 = normal). */
  fieldAt(x: number, z: number, radius = 0): FloorField {
    const f: FloorField = { pushX: 0, pushZ: 0, grip: 1 };
    for (const h of this.hazards) {
      if (Math.abs(x - h.x) > h.w / 2 + radius || Math.abs(z - h.z) > h.d / 2 + radius) continue;
      if (h.kind === 'gust' && h.push) {
        f.pushX += h.push.x;
        f.pushZ += h.push.z;
      } else if (h.kind === 'mucus') f.grip = Math.min(f.grip, h.grip ?? 0.3);
    }
    return f;
  }
}

/** The non-damaging part of the floor under a target. */
export interface FloorField {
  pushX: number;
  pushZ: number;
  grip: number;
}

export interface ChestBroken {
  chest: ChestDef;
  index: number;
  loot: Record<string, number>;
}

/** Breakable crates: solid while intact, `hit` chips them, the last hit breaks them and reports the loot. */
export class ChestSet {
  private hp: number[];

  constructor(readonly chests: readonly ChestDef[]) {
    this.hp = chests.map((c) => c.hp);
  }

  intact(index: number): boolean {
    return (this.hp[index] ?? 0) > 0;
  }

  /** Footprints of the chests still standing (index kept so views can match them). */
  solids(): { index: number; box: Box; h: number }[] {
    return this.chests.flatMap((c, index) =>
      this.intact(index) ? [{ index, box: { x: c.x, z: c.z, hx: c.size / 2, hz: c.size / 2 }, h: c.size * 0.8 }] : [],
    );
  }

  /** Damage every intact chest whose box is within `radius` of (x, z). Returns the ones this broke. */
  hit(x: number, z: number, radius: number, damage = 1): ChestBroken[] {
    const broken: ChestBroken[] = [];
    this.chests.forEach((c, index) => {
      if (!this.intact(index)) return;
      if (Math.abs(x - c.x) > c.size / 2 + radius || Math.abs(z - c.z) > c.size / 2 + radius) return;
      this.hp[index] = Math.max(0, this.hp[index]! - damage);
      if (this.hp[index] === 0) broken.push({ chest: c, index, loot: c.loot });
    });
    return broken;
  }
}
