// The panel behind E at a building. Generic: everything it shows is read from the building's data and from
// the items that name it (weapons crafted here, upgrades gated by it, skills its levels unlock).
// A new building or weapon in JSON shows up here without touching this file.
import { skillName } from '../meta';
import { armorText, costText, requirementText, secondsText, statText, unlockInfo } from './format';
import { el } from './Hud';
import { panelFrame } from './Modal';
import type { TownView } from './townApi';
import { button, costChips, heading } from './widgets';

export interface PanelHooks {
  /** Called after a successful purchase/equip so the UI can play a sound. */
  onAction?: (kind: 'build' | 'upgrade' | 'equip' | 'denied') => void;
}

/** Runs after the town call, so the call happens whether or not anyone listens. */
function act(hooks: PanelHooks, kind: 'build' | 'upgrade' | 'equip' | 'denied'): void {
  hooks.onAction?.(kind);
}

export function buildingPanel(town: TownView, buildingId: string, close: () => void, hooks: PanelHooks = {}): HTMLElement {
  const b = town.meta.buildings.get(buildingId);
  if (!b) return panelFrame('Unknown building', null, [el('p', { className: 'bad', text: `No building "${buildingId}" in data.` })], close);

  const level = town.buildingLevel(b.id);
  const max = b.levels.length - 1;
  const next = town.nextBuildingLevel(b.id);
  const body: HTMLElement[] = [];

  const intro = b.levels[level]?.text ?? (level === 0 ? 'Ruined. Rebuild it to put it to use.' : b.text);
  if (intro) body.push(el('p', { className: 'dim', text: intro }));

  // Ladder: every level, what it unlocks, where you are.
  const ladder = el('div', { className: 'ladder' });
  for (let i = 1; i <= max; i++) {
    const lv = b.levels[i]!;
    const state = i <= level ? 'done' : i === level + 1 ? 'next' : '';
    const what = [...lv.unlocks.map((u) => unlockInfo(town, u).name), ...(lv.produces ? [`Produces ${costText(town, lv.produces)} per run`] : [])];
    const text = lv.text ?? (what.length ? what.join(', ') : 'Stronger');
    ladder.append(el('div', { className: `row ${state}` }, el('span', { className: 'n', text: i <= level ? '✓' : `L${i}` }), el('span', { text })));
  }
  body.push(heading('Levels'), ladder);

  // Next level: cost vs what you own, then the button.
  if (next) {
    body.push(heading(`${level === 0 ? 'Rebuild' : 'Upgrade'} to level ${level + 1}`), costChips(town, next.cost));
    const missing = town.missing(next.cost);
    const afford = Object.keys(missing).length === 0;
    const label = level === 0 ? 'Build' : 'Upgrade';
    const buildBtn = button(label, () => {
      const r = town.upgradeBuilding(b.id);
      act(hooks, r.ok ? (level === 0 ? 'build' : 'upgrade') : 'denied');
    }, { primary: true, disabled: !afford, key: 'build' });
    buildBtn.dataset.action = 'build';
    body.push(buildBtn);
    if (!afford) body.push(el('span', { className: 'hint bad', text: `Missing ${costText(town, missing)}` }));
  } else {
    body.push(el('p', { className: 'good', text: 'Fully upgraded.' }));
  }

  // Sections found by scanning the data, not by building id.
  body.push(
    ...weaponSection(town, b.id, hooks),
    ...armorSection(town, b.id, hooks),
    ...upgradeSection(town, b.id, hooks),
    ...blueprintSection(town, b.id, hooks),
    ...medicineSection(town, b.id),
    ...productionSection(town, b.id),
  );

  return panelFrame(b.name, `Level ${level}/${max}`, body, close);
}

/** Weapons this building crafts (weapon.craft.building) or lists in a level's unlocks. */
function weaponSection(town: TownView, bid: string, hooks: PanelHooks): HTMLElement[] {
  const b = town.meta.buildings.get(bid)!;
  const ids = new Set<string>();
  for (const l of b.levels) for (const u of l.unlocks) if (u.startsWith('weapon:')) ids.add(u.slice(7));
  for (const w of town.meta.weapons.values()) if (w.craft?.building === bid) ids.add(w.id);
  if (!ids.size) return [];
  const items = el('div', { className: 'items' });
  for (const id of ids) {
    const w = town.meta.weapons.get(id);
    if (!w) continue;
    const owned = town.isUnlocked('weapon', id);
    const equipped = town.loadout.weapon === id;
    const reqLevel = w.craft?.level ?? b.levels.findIndex((l) => l.unlocks.includes(`weapon:${id}`));
    items.append(
      itemRow(w.name, owned ? (w.hold ? `Tap: combo · Hold: ${skillName(w.hold)} · RMB: ${skillName(w.secondary)}` : `RMB: ${skillName(w.secondary)}`) : `Unlocks at ${b.name} level ${reqLevel}`, owned, [
        button(equipped ? 'Equipped' : 'Equip', () => act(hooks, town.equip('weapon', id) ? 'equip' : 'denied'), { disabled: !owned || equipped, on: equipped, key: `equip:weapon:${id}` }),
      ]),
    );
  }
  return [heading('Weapons'), items];
}

/** Ids of `kind` that a building's levels unlock, with the level that does it. */
function unlockedBy(town: TownView, bid: string, kind: string): { id: string; level: number }[] {
  const b = town.meta.buildings.get(bid)!;
  const out: { id: string; level: number }[] = [];
  b.levels.forEach((l, level) => {
    for (const u of l.unlocks) if (u.startsWith(`${kind}:`)) out.push({ id: u.slice(kind.length + 1), level });
  });
  return out;
}

/** Armor this building unlocks (Armory): one slot, equip or take off. */
function armorSection(town: TownView, bid: string, hooks: PanelHooks): HTMLElement[] {
  const list = unlockedBy(town, bid, 'armor');
  if (!list.length) return [];
  const b = town.meta.buildings.get(bid)!;
  const items = el('div', { className: 'items' });
  for (const { id, level } of list) {
    const a = town.meta.armor.get(id);
    if (!a) continue;
    const owned = town.isUnlocked('armor', id);
    const equipped = town.loadout.armor === id;
    const sub = owned ? [armorText(a), a.text].filter(Boolean).join(' · ') : `Unlocks at ${b.name} level ${level}`;
    items.append(
      itemRow(a.name, sub, owned, [
        button(equipped ? 'Take off' : 'Equip', () => act(hooks, town.equip('armor', equipped ? null : id) ? 'equip' : 'denied'), { disabled: !owned, on: equipped, key: `equip:armor:${id}` }),
      ]),
    );
  }
  return [heading('Armor'), items];
}

/** Blueprints this building builds (Adaptation Lab): found ones to build, built ones in the DNA pool. */
function blueprintSection(town: TownView, bid: string, hooks: PanelHooks): HTMLElement[] {
  // A blueprint belongs to the building its `requires` names; starters have none, so they go to the first building that others name.
  const owner = (d: { requires?: string }, fallback: string) => d.requires?.split(':')[0] ?? fallback;
  const defs = [...town.meta.blueprints.values()];
  const home = defs.find((d) => d.requires)?.requires?.split(':')[0];
  if (!home || !defs.some((d) => owner(d, home) === bid)) return [];
  const mine = town.blueprintList().filter((e) => owner(e.def, home) === bid);
  const found = mine.filter((e) => e.status === 'found');
  const built = mine.filter((e) => e.status === 'built');
  const what = (d: { adaptation?: string; special?: string; tier: number; text?: string }) =>
    [`Tier ${d.tier}`, d.special ? 'Special (Q)' : 'Adaptation', d.text].filter(Boolean).join(' · ');

  const foundBox = el('div', { className: 'items' });
  if (!found.length) foundBox.append(el('p', { className: 'dim', text: 'None waiting. Bosses, elites and nodes drop blueprints in runs.' }));
  for (const { def, locked } of found) {
    const can = !locked && Object.keys(town.missing(def.cost)).length === 0;
    const sub = locked && def.requires ? `Needs ${requirementText(town, def.requires)}` : what(def);
    foundBox.append(
      itemRow(def.name, sub, !locked, [costChips(town, def.cost), button('Build', () => act(hooks, town.buildBlueprint(def.id).ok ? 'build' : 'denied'), { primary: true, disabled: !can, key: `blueprint:${def.id}` })]),
    );
  }
  const builtBox = el('div', { className: 'items' });
  for (const { def } of built) builtBox.append(itemRow(def.name, what(def), true, [el('span', { className: 'good', text: '✓ Built' })]));
  return [heading('Blueprints found'), foundBox, heading(`In your DNA pool (${built.length})`), builtBox];
}

/** Medicines this building researches (Medicine Lab), with duration including the lab's boost. */
function medicineSection(town: TownView, bid: string): HTMLElement[] {
  const list = unlockedBy(town, bid, 'medicine');
  if (!list.length) return [];
  const b = town.meta.buildings.get(bid)!;
  const items = el('div', { className: 'items' });
  for (const { id, level } of list) {
    const m = town.meta.medicines.get(id);
    if (!m) continue;
    const owned = town.isUnlocked('medicine', id);
    const sub = owned ? [secondsText(town.medicineDuration(id)), m.text].filter(Boolean).join(' · ') : `Researched at ${b.name} level ${level}`;
    items.append(itemRow(m.name, sub, owned, [el('span', owned ? { className: 'good', text: '✓ Researched' } : { className: 'dim', text: 'Locked' })]));
  }
  return [heading('Substances'), items];
}

/** Character upgrades gated by this building (Marrow Gym). */
function upgradeSection(town: TownView, bid: string, hooks: PanelHooks): HTMLElement[] {
  const ups = [...town.meta.upgrades.values()].filter((u) => u.requires.split(':')[0] === bid);
  if (!ups.length) return [];
  const items = el('div', { className: 'items' });
  for (const u of ups) {
    const lvl = town.upgradeLevel(u.id);
    const nextCost = u.levels[lvl]?.cost;
    const locked = !town.meets(u.requires);
    const missing = nextCost ? town.missing(nextCost) : {};
    const can = !locked && !!nextCost && Object.keys(missing).length === 0;
    const sub = locked ? `Needs ${requirementText(town, u.requires)}` : `${statText(u.stat, u.perLevel)} per level · ${lvl}/${u.levels.length}`;
    const side: HTMLElement[] = nextCost
      ? [costChips(town, nextCost), button('Buy', () => act(hooks, town.buyUpgrade(u.id).ok ? 'upgrade' : 'denied'), { primary: true, disabled: !can, key: `buy:${u.id}` })]
      : [el('span', { className: 'good', text: 'Max' })];
    items.append(itemRow(u.name, sub, !locked, side));
  }
  return [heading('Character upgrades'), items];
}

/** Output of this building after each run, now and at the next level. */
function productionSection(town: TownView, bid: string): HTMLElement[] {
  const b = town.meta.buildings.get(bid)!;
  if (!b.levels.some((l) => l.produces)) return [];
  const lvl = town.buildingLevel(bid);
  const now = b.levels[lvl]?.produces;
  const nxt = b.levels[lvl + 1]?.produces;
  return [
    heading('Production per run'),
    el('p', { text: now ? costText(town, now) : 'Nothing yet' }),
    ...(nxt ? [el('p', { className: 'dim', text: `Next level: ${costText(town, nxt)}` })] : []),
  ];
}

function itemRow(title: string, sub: string, owned: boolean, side: HTMLElement[]): HTMLElement {
  return el(
    'div',
    { className: `item${owned ? '' : ' locked'}` },
    el('div', { className: 'what' }, el('b', { text: title }), el('span', { className: 'dim', text: sub })),
    el('div', { className: 'side' }, ...side),
  );
}
