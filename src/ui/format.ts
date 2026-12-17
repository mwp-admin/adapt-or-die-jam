// Pure text helpers shared by every panel. No DOM here, so they're unit-tested.
import type { Cost, TownView } from './townApi';

/** "armory" -> "Armory". Fallback name for ids that have no def (skills, adaptations). */
export function prettyId(id: string): string {
  return id
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function resourceName(town: TownView, id: string): string {
  return town.meta.resources.get(id)?.name ?? prettyId(id);
}

/** One cost line per resource, with what you own: [{id, need, have, short}]. Empty cost -> []. */
export function costRows(town: TownView, cost: Cost): { id: string; need: number; have: number; short: boolean }[] {
  return Object.entries(cost).map(([id, need]) => {
    const have = town.resource(id);
    return { id, need, have, short: have < need };
  });
}

/** "10 Calcium, 20 Glucose" or "Free". */
export function costText(town: TownView, cost: Cost): string {
  const parts = Object.entries(cost).map(([id, n]) => `${n} ${resourceName(town, id)}`);
  return parts.length ? parts.join(', ') : 'Free';
}

/** "3-6 Oxygen, up to 2 Iron" style loot summary for the incursion card. */
export function lootText(town: TownView, loot: Record<string, [number, number]>): string {
  const parts = Object.entries(loot)
    .filter(([, [, hi]]) => hi > 0)
    .map(([id, [lo, hi]]) => `${lo === hi ? lo : lo > 0 ? `${lo}-${hi}` : `up to ${hi}`} ${resourceName(town, id)}`);
  return parts.length ? parts.join(', ') : 'Nothing';
}

/** "tree:2" -> "Bloodstream Tree level 2". Shown on locked cards and panels. */
export function requirementText(town: TownView, requirement: string): string {
  const [bid, lvl] = requirement.split(':') as [string, string];
  const b = town.meta.buildings.get(bid);
  return `${b?.name ?? prettyId(bid)} level ${lvl}`;
}

/** "weapon:spear" -> {kind:'weapon', id:'spear', name:'Spear'}. Names come from data when the kind has defs. */
export function unlockInfo(town: TownView, token: string): { kind: string; id: string; name: string } {
  const [kind = '', id = ''] = token.split(':');
  const name =
    kind === 'weapon'
      ? town.meta.weapons.get(id)?.name
      : kind === 'incursion'
        ? town.meta.incursions.get(id)?.name
        : kind === 'armor'
          ? town.meta.armor.get(id)?.name
          : kind === 'medicine'
            ? town.meta.medicines.get(id)?.name
            : undefined;
  return { kind, id, name: name ?? prettyId(id) };
}

/** Upgrade effect for the Gym: maxHp +20, damage +10%, dashCharges +1, dnaGain +15%. */
export function statText(stat: string, amount: number): string {
  const sign = amount >= 0 ? '+' : '-';
  const a = Math.abs(amount);
  if (stat === 'damage' || stat === 'dnaGain' || stat === 'moveSpeed') return `${sign}${Math.round(a * 100)}% ${STAT_NAMES[stat]}`;
  return `${sign}${a} ${STAT_NAMES[stat] ?? prettyId(stat)}`;
}
const STAT_NAMES: Record<string, string> = {
  maxHp: 'Max HP',
  damage: 'damage',
  dashCharges: 'dash charges',
  dnaGain: 'DNA gain',
  moveSpeed: 'move speed',
};

/** Why an incursion is closed, as "Bloodstream Tree level 1", or null when it's open. Reads `requires` and the building level that lists it. */
export function incursionLock(town: TownView, id: string): string | null {
  if (town.incursionOpen(id)) return null;
  const inc = town.meta.incursions.get(id);
  if (inc?.requires && !town.meets(inc.requires)) return requirementText(town, inc.requires);
  for (const b of town.meta.buildings.values()) {
    const lvl = b.levels.findIndex((l) => l.unlocks.includes(`incursion:${id}`));
    if (lvl > 0) return `${b.name} level ${lvl}`;
  }
  return 'something not built yet';
}

/** Armor effect line: "-15% damage taken, reflects 3". */
export function armorText(a: { damageTaken: number; thorns?: number }): string {
  const parts: string[] = [];
  const cut = Math.round((1 - a.damageTaken) * 100);
  if (cut !== 0) parts.push(`${cut > 0 ? '-' : '+'}${Math.abs(cut)}% damage taken`);
  if (a.thorns) parts.push(`reflects ${a.thorns}`);
  return parts.join(', ') || 'No effect';
}

/** "10s" or "15s" for medicine durations. */
export const secondsText = (s: number): string => `${Math.round(s * 10) / 10}s`;
