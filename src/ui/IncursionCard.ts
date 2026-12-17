// The card on the body map: what an incursion pays and what it throws at you. Pure DOM from data.
import { lootText, prettyId, requirementText, costText } from './format';
import { el } from './Hud';
import type { IncursionDef, TownView } from './townApi';
import { button } from './widgets';

export function incursionCard(town: TownView, inc: IncursionDef, color: string, go: () => void): HTMLElement {
  const open = town.incursionOpen(inc.id);
  const dots = '●'.repeat(inc.difficulty) + '○'.repeat(Math.max(0, 3 - inc.difficulty));
  const rows: [string, string][] = [
    ['Danger', dots],
    ['Germs', inc.enemies.map(prettyId).join(', ')],
    ['Boss', prettyId(inc.boss)],
    ['Pays', lootText(town, inc.loot)],
    ['Boss drop', Object.keys(inc.bossLoot).length ? costText(town, inc.bossLoot) : 'Nothing'],
    ['Rooms', `${inc.rooms} + boss`],
  ];
  const grid = el('div', { className: 'rows' });
  for (const [k, v] of rows) grid.append(el('span', { className: 'k', text: k }), el('span', { text: v }));

  const lock = inc.requires && !town.meets(inc.requires) ? el('div', { className: 'lockbox', text: `Locked: needs ${requirementText(town, inc.requires)}` }) : null;
  const goBtn = button(open ? 'Go' : 'Locked', go, { primary: true, disabled: !open, key: 'go' });
  goBtn.dataset.action = 'go';

  return el(
    'div',
    { className: 'panel card' },
    el('h2', {}, el('span', { className: 'biome', style: { background: color } }), inc.name),
    ...(inc.text ? [el('p', { className: 'dim', text: inc.text })] : []),
    grid,
    ...(lock ? [lock] : []),
    goBtn,
  );
}
