// The panel behind E at a building. Generic: everything it shows is read from the building's data and from
// the items that name it (weapons crafted here, upgrades gated by it, skills its levels unlock).
// A new building or weapon in JSON shows up here without touching this file.
import { skillInfo, skillName } from '../meta';
import { costText, prettyId, requirementText, statText, unlockInfo } from './format';
import { el } from './Hud';
import { panelFrame } from './Modal';
import type { SlotKind, TownView } from './townApi';
import { button, costChips, heading } from './widgets';

export interface PanelHooks {
  /** Called after a successful purchase/equip so the UI can play a sound. */
  onAction?: (kind: 'build' | 'upgrade' | 'equip' | 'denied') => void;
}

const SLOTS: { kind: SlotKind; title: string }[] = [
  { kind: 'weapon', title: 'Weapons' },
  { kind: 'secondary', title: 'Secondary skills' },
  { kind: 'special', title: 'Special skills' },
];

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
  body.push(...weaponSection(town, b.id, hooks), ...skillSections(town, b.id, hooks), ...upgradeSection(town, b.id, hooks), ...productionSection(town, b.id));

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
      itemRow(w.name, owned ? (w.hold ? `Tap: combo · Hold: ${skillName(w.hold)}` : 'Primary weapon') : `Unlocks at ${b.name} level ${reqLevel}`, owned, [
        button(equipped ? 'Equipped' : 'Equip', () => act(hooks, town.equip('weapon', id) ? 'equip' : 'denied'), { disabled: !owned || equipped, on: equipped, key: `equip:weapon:${id}` }),
      ]),
    );
  }
  return [heading('Weapons'), items];
}

/** Secondary/special skills this building unlocks: list, equip one per slot, or clear the slot. */
function skillSections(town: TownView, bid: string, hooks: PanelHooks): HTMLElement[] {
  const b = town.meta.buildings.get(bid)!;
  const out: HTMLElement[] = [];
  for (const slot of SLOTS.filter((s) => s.kind !== 'weapon')) {
    const kind = slot.kind as 'secondary' | 'special';
    const levelOf = new Map<string, number>();
    b.levels.forEach((l, i) => l.unlocks.forEach((u) => u.startsWith(`${kind}:`) && levelOf.set(u.slice(kind.length + 1), i)));
    if (!levelOf.size) continue;
    const items = el('div', { className: 'items' });
    for (const [id, lvl] of levelOf) {
      const owned = town.isUnlocked(kind, id);
      const equipped = town.loadout[kind] === id;
      items.append(
        itemRow(skillName(id), owned ? (equipped ? 'Equipped for runs' : skillInfo(id).text || 'Unlocked') : `Unlocks at ${b.name} level ${lvl}`, owned, [
          button(equipped ? 'Unequip' : 'Equip', () => act(hooks, town.equip(kind, equipped ? null : id) ? 'equip' : 'denied'), { disabled: !owned, on: equipped, key: `equip:${kind}:${id}` }),
        ]),
      );
    }
    out.push(heading(slot.title), items);
  }
  // Adaptations: no equip, they join the run pool.
  const adapts = b.levels.flatMap((l, i) => l.unlocks.filter((u) => u.startsWith('adaptation:')).map((u) => ({ id: u.slice(11), lvl: i })));
  if (adapts.length) {
    const items = el('div', { className: 'items' });
    for (const a of adapts) {
      const owned = town.isUnlocked('adaptation', a.id);
      items.append(itemRow(prettyId(a.id), owned ? 'In your run pool' : `Unlocks at ${b.name} level ${a.lvl}`, owned, []));
    }
    out.push(heading('Adaptations'), items);
  }
  return out;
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
