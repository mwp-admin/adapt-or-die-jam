// The one Town the running game uses: built from bundled data/meta, saved to localStorage.
// Scenes and UI call `getTown()`; tests build their own `new Town(meta)` and never touch this.
import { SaveStore, type KeyValueStorage } from './save';
import { loadMeta, formatMetaError, type MetaContent } from './loader';
import { metaFiles } from './dataFiles';
import { dataFiles } from '../core/content/dataFiles';
import type { Town } from './town';

let town: Town | null = null;

/** Lazy singleton. Throws with every data error listed if data/meta is invalid. */
export function getTown(storage: KeyValueStorage = localStorage): Town {
  if (town) return town;
  const { meta, errors } = loadMeta(metaFiles);
  if (!meta) throw new Error(`data/meta is invalid:\n${errors.map(formatMetaError).join('\n')}`);
  town = new SaveStore(storage).load(meta).town;
  return town;
}

export function getMeta(): MetaContent {
  return getTown().meta;
}

/** "heavy_slam" -> "Heavy Slam". Used when a skill has no `name`. */
export function prettifyId(id: string): string {
  return id.split(/[_-]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** Display name for a skill id: `name` from data/skills/<id>.json when it exists, else a prettified id. */
export function skillName(id: string): string {
  return skillInfo(id).name;
}

export function skillInfo(id: string): { name: string; text: string } {
  const raw = dataFiles[`../../../data/skills/${id}.json`] ?? Object.entries(dataFiles).find(([k]) => k.endsWith(`/data/skills/${id}.json`))?.[1];
  const def = raw as { name?: string; text?: string } | undefined;
  return { name: def?.name ?? prettifyId(id), text: def?.text ?? '' };
}

/** Tests only: drop the singleton. */
export function resetTownForTests() {
  town = null;
}
