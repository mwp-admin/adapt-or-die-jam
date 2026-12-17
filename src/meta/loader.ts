// Loads and cross-checks data/meta/**. Errors read `file › path: why`, like core content.
// Bad data never half-loads: loadMeta returns meta only when there are no errors.
import type { z } from 'zod';
import {
  Building, Incursion, MetaConfig, Resource, Upgrade, Weapon,
  type BuildingDef, type IncursionDef, type MetaConfigDef, type ResourceDef, type UpgradeDef, type WeaponDef,
} from './schema';

export interface MetaError {
  file: string;
  path: string;
  message: string;
}

export interface MetaContent {
  config: MetaConfigDef;
  resources: Map<string, ResourceDef>;
  buildings: Map<string, BuildingDef>;
  incursions: Map<string, IncursionDef>;
  weapons: Map<string, WeaponDef>;
  upgrades: Map<string, UpgradeDef>;
}

export interface MetaLoadOptions {
  /** Skill ids from core content; when given, weapon combos/holds and secondary/special unlocks must exist. */
  skillIds?: Iterable<string>;
  /** Germ and boss character ids from core content; when given, incursion enemies/bosses must exist. */
  characterIds?: Iterable<string>;
}

const FOLDERS = { resources: Resource, buildings: Building, incursions: Incursion, weapons: Weapon, upgrades: Upgrade } as const;
type Folder = keyof typeof FOLDERS;

export function formatMetaError(e: MetaError): string {
  return `${e.file}${e.path ? ` › ${e.path}` : ''}: ${e.message}`;
}

/** `files` maps a path containing `data/meta/...` (or relative to it, e.g. "buildings/bone_forge.json") to parsed JSON. */
export function loadMeta(files: Record<string, unknown>, opts: MetaLoadOptions = {}): { meta: MetaContent | null; errors: MetaError[] } {
  const errors: MetaError[] = [];
  const err = (file: string, path: string, message: string) => errors.push({ file, path, message });
  const parse = <S extends z.ZodType>(schema: S, file: string, data: unknown): z.infer<S> | null => {
    const r = schema.safeParse(data);
    if (r.success) return r.data;
    for (const issue of r.error.issues) err(file, issue.path.map(String).join('.'), issue.message);
    return null;
  };

  const maps = { resources: new Map<string, ResourceDef>(), buildings: new Map<string, BuildingDef>(), incursions: new Map<string, IncursionDef>(), weapons: new Map<string, WeaponDef>(), upgrades: new Map<string, UpgradeDef>() };
  const fileOf = new Map<string, string>(); // "folder/id" -> file, for cross-ref errors
  let config: MetaConfigDef | null = null;

  for (const [fullPath, data] of Object.entries(files)) {
    const rel = fullPath.replace(/^.*?data\/meta\//, '');
    const file = `data/meta/${rel}`;
    const m = /^(?:(resources|buildings|incursions|weapons|upgrades)\/)?([^/]+)\.json$/.exec(rel);
    if (!m || (!m[1] && m[2] !== 'config')) {
      err(file, '', 'unexpected file: use resources/, buildings/, incursions/, weapons/, upgrades/ or config.json');
      continue;
    }
    const name = m[2]!;
    if (!m[1]) {
      config = parse(MetaConfig, file, data);
      continue;
    }
    const folder = m[1] as Folder;
    const def = parse(FOLDERS[folder], file, data) as { id: string } | null;
    if (!def) continue;
    if (def.id !== name) err(file, 'id', `must equal the file name "${name}" (got ${JSON.stringify(def.id)})`);
    (maps[folder] as Map<string, unknown>).set(name, def);
    fileOf.set(`${folder}/${name}`, file);
  }
  if (!config) err('data/meta/config.json', '', 'missing');

  const at = (folder: Folder, id: string) => fileOf.get(`${folder}/${id}`) ?? `data/meta/${folder}/${id}.json`;
  const checkCost = (folder: Folder, id: string, path: string, cost: Record<string, number>) => {
    for (const r of Object.keys(cost)) if (!maps.resources.has(r)) err(at(folder, id), path, `unknown resource "${r}"`);
  };
  const skills = opts.skillIds ? new Set(opts.skillIds) : null;
  const chars = opts.characterIds ? new Set(opts.characterIds) : null;

  // Cross references.
  for (const b of maps.buildings.values()) {
    b.levels.forEach((lvl, i) => {
      checkCost('buildings', b.id, `levels.${i}.cost`, lvl.cost);
      if (lvl.produces) checkCost('buildings', b.id, `levels.${i}.produces`, lvl.produces);
      if (i === 0 && Object.keys(lvl.cost).length) err(at('buildings', b.id), 'levels.0.cost', 'level 0 is the ruin and is free');
      lvl.unlocks.forEach((u, j) => checkUnlock(u, at('buildings', b.id), `levels.${i}.unlocks.${j}`));
    });
  }
  function checkUnlock(u: string, file: string, path: string) {
    const [kind, uid] = u.split(':') as [string, string];
    if (kind === 'weapon' && !maps.weapons.has(uid)) err(file, path, `unknown weapon "${uid}"`);
    else if (kind === 'incursion' && !maps.incursions.has(uid)) err(file, path, `unknown incursion "${uid}"`);
    else if ((kind === 'secondary' || kind === 'special') && skills && !skills.has(uid)) err(file, path, `unknown skill "${uid}"`);
  }
  const checkReq = (req: string, file: string, path: string) => {
    const [bid, lvl] = req.split(':') as [string, string];
    const b = maps.buildings.get(bid);
    if (!b) err(file, path, `unknown building "${bid}"`);
    else if (Number(lvl) >= b.levels.length) err(file, path, `${bid} only has levels 0-${b.levels.length - 1}`);
  };
  for (const inc of maps.incursions.values()) {
    const f = at('incursions', inc.id);
    for (const r of Object.keys(inc.loot)) if (!maps.resources.has(r)) err(f, `loot.${r}`, `unknown resource "${r}"`);
    checkCost('incursions', inc.id, 'bossLoot', inc.bossLoot);
    if (inc.requires) checkReq(inc.requires, f, 'requires');
    if (chars) {
      for (const e of [...inc.enemies, inc.boss]) if (!chars.has(e)) err(f, 'enemies', `unknown character "${e}"`);
    }
  }
  for (const u of maps.upgrades.values()) {
    const f = at('upgrades', u.id);
    checkReq(u.requires, f, 'requires');
    u.levels.forEach((l, i) => checkCost('upgrades', u.id, `levels.${i}.cost`, l.cost));
  }
  for (const w of maps.weapons.values()) {
    const f = at('weapons', w.id);
    if (skills) for (const s of [...w.combo, ...(w.hold ? [w.hold] : [])]) if (!skills.has(s)) err(f, 'combo', `unknown skill "${s}"`);
    if (w.craft) {
      const b = maps.buildings.get(w.craft.building);
      if (!b) err(f, 'craft.building', `unknown building "${w.craft.building}"`);
      else if (!b.levels[w.craft.level]?.unlocks.includes(`weapon:${w.id}`)) {
        err(f, 'craft', `${w.craft.building} level ${w.craft.level} does not list "weapon:${w.id}" in its unlocks`);
      }
    } else if (!w.starter && ![...maps.buildings.values()].some((b) => b.levels.some((l) => l.unlocks.includes(`weapon:${w.id}`)))) {
      err(f, '', `weapon is neither a starter nor unlocked by any building level (unobtainable)`);
    }
  }
  if (config) {
    const cf = 'data/meta/config.json';
    for (const r of Object.keys(config.startResources)) if (!maps.resources.has(r)) err(cf, `startResources.${r}`, `unknown resource "${r}"`);
    config.startUnlocks.forEach((u, i) => checkUnlock(u, cf, `startUnlocks.${i}`));
    const l = config.startLoadout;
    if (!maps.weapons.has(l.weapon)) err(cf, 'startLoadout.weapon', `unknown weapon "${l.weapon}"`);
    else if (!maps.weapons.get(l.weapon)!.starter && !config.startUnlocks.includes(`weapon:${l.weapon}`)) err(cf, 'startLoadout.weapon', `"${l.weapon}" is not unlocked at start`);
    for (const k of ['secondary', 'special'] as const) {
      const s = l[k];
      if (s && !config.startUnlocks.includes(`${k}:${s}`)) err(cf, `startLoadout.${k}`, `"${s}" is not in startUnlocks`);
    }
  }

  if (errors.length || !config) return { meta: null, errors };
  return { meta: { config, ...maps }, errors };
}
