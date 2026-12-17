// Save/load of the Town to localStorage (or anything with getItem/setItem/removeItem).
// A save is never trusted: it's parsed, migrated, then sanitised against the current data, so a data edit
// (a removed building, a smaller max level, an unlocked weapon that no longer exists) can't corrupt the game.
import type { MetaContent } from './loader';
import { SAVE_VERSION, SaveData, type SaveDataT } from './schema';
import { Town } from './town';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_KEY = 'adapt-or-die/save';

/** Upgrades old saves one version at a time. Add `n: (raw) => ...` that returns version n+1 when SAVE_VERSION grows. */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // v1 -> v2 (GDD 0.2): the weapon owns its secondary and specials come from DNA picks, so the loadout keeps only weapon + armor; blueprints start empty.
  1: (raw) => {
    const { secondary: _s, special: _p, ...loadout } = (raw.loadout ?? {}) as Record<string, unknown>;
    return { ...raw, version: 2, loadout, blueprints: {} };
  },
  // v2 -> v3 (GDD 0.5): the boss is rolled per visit, so the save counts visits and remembers the rolled boss.
  2: (raw) => ({ ...raw, version: 3, visits: {}, nextBoss: {} }),
};

export type LoadStatus = 'fresh' | 'loaded' | 'reset';

/** Parse + migrate + sanitise. Returns null if the data is unusable. */
export function readSave(meta: MetaContent, text: string): SaveDataT | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  let obj = raw as Record<string, unknown>;
  while (typeof obj.version === 'number' && obj.version < SAVE_VERSION) {
    const step = MIGRATIONS[obj.version];
    if (!step) return null;
    obj = step(obj);
  }
  const parsed = SaveData.safeParse(obj);
  if (!parsed.success || parsed.data.version !== SAVE_VERSION) return null;
  return sanitise(meta, parsed.data);
}

function sanitise(meta: MetaContent, s: SaveDataT): SaveDataT {
  const fresh = Town.freshState(meta);
  const resources: Record<string, number> = {};
  for (const [r, n] of Object.entries(s.resources)) if (meta.resources.has(r)) resources[r] = n;
  const buildings = { ...fresh.buildings };
  for (const b of meta.buildings.values()) buildings[b.id] = Math.min(s.buildings[b.id] ?? 0, b.levels.length - 1);
  const upgrades: Record<string, number> = {};
  for (const u of meta.upgrades.values()) if (s.upgrades[u.id]) upgrades[u.id] = Math.min(s.upgrades[u.id]!, u.levels.length);
  const blueprints: SaveDataT['blueprints'] = {};
  for (const b of meta.blueprints.values()) if (!b.starter && s.blueprints[b.id]) blueprints[b.id] = s.blueprints[b.id]!;
  const wins: Record<string, number> = {};
  for (const [id, n] of Object.entries(s.wins)) if (meta.incursions.has(id)) wins[id] = n;
  const visits: Record<string, number> = {};
  for (const [id, n] of Object.entries(s.visits)) if (meta.incursions.has(id)) visits[id] = n;
  const nextBoss: Record<string, string> = {};
  for (const [id, b] of Object.entries(s.nextBoss)) if (meta.incursions.get(id)?.bosses.includes(b) && meta.bossMeta.has(b)) nextBoss[id] = b;
  const out: SaveDataT = { ...s, resources, buildings, upgrades, blueprints, wins, visits, nextBoss, loadout: { ...s.loadout } };
  // Loadout must be unlocked under the sanitised levels; otherwise fall back to the fresh-save loadout.
  const town = new Town(meta, out);
  const l = out.loadout;
  if (!town.isUnlocked('weapon', l.weapon)) l.weapon = fresh.loadout.weapon;
  if (l.armor && !town.isUnlocked('armor', l.armor)) delete l.armor;
  return out;
}

export class SaveStore {
  constructor(private storage: KeyValueStorage, private key = SAVE_KEY) {}

  /** Loads the save (or a fresh town) and autosaves from then on. A corrupt save is kept under `<key>.bad` for debugging. */
  load(meta: MetaContent): { town: Town; status: LoadStatus } {
    const text = this.read();
    let town: Town;
    let status: LoadStatus;
    if (text === null) {
      town = new Town(meta);
      status = 'fresh';
    } else {
      const data = readSave(meta, text);
      if (data) {
        town = new Town(meta, data);
        status = 'loaded';
      } else {
        this.write(`${this.key}.bad`, text);
        town = new Town(meta);
        status = 'reset';
      }
    }
    town.onChange(() => this.save(town));
    if (status !== 'loaded') this.save(town);
    return { town, status };
  }

  save(town: Town) {
    this.write(this.key, JSON.stringify(town.state));
  }
  clear() {
    try {
      this.storage.removeItem(this.key);
    } catch {
      /* storage unavailable: nothing to clear */
    }
  }

  // Storage can throw (private mode, quota): the game must keep running without saves.
  private read(): string | null {
    try {
      return this.storage.getItem(this.key);
    } catch {
      return null;
    }
  }
  private write(key: string, value: string) {
    try {
      this.storage.setItem(key, value);
    } catch {
      /* storage full or blocked: play on unsaved */
    }
  }
}
