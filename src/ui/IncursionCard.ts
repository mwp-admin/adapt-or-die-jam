// The card on the body map: what an incursion pays and what it throws at you. Pure DOM from data.
import { costText, incursionLock, lootText, prettyId } from './format';
import { el } from './Hud';
import type { IncursionDef, TownView } from './townApi';
import { button } from './widgets';

export function incursionCard(town: TownView, inc: IncursionDef, color: string, go: () => void): HTMLElement {
  const open = town.incursionOpen(inc.id);
  const threat = inc.threat ?? inc.difficulty ?? 1;
  const dots = '●'.repeat(threat) + '○'.repeat(Math.max(0, 3 - threat));
  const boss = town.rolledBoss?.(inc.id) ?? inc.bosses?.[0] ?? inc.boss;
  const features = inc.features?.length ? inc.features.map(prettyId).join(', ') : 'None';
  const rows: [string, string][] = [
    ['Threat', dots],
    ['Features', features],
    ['Boss', boss ? prettyId(boss) : 'Unknown'],
    ['Pays', lootText(town, inc.loot)],
    ['Boss drop', Object.keys(inc.bossLoot).length ? costText(town, inc.bossLoot) : 'Nothing'],
    ['Rooms', `${inc.rooms} + boss`],
  ];
  const grid = el('div', { className: 'rows' });
  for (const [k, v] of rows) grid.append(el('span', { className: 'k', text: k }), el('span', { text: v }));

  const why = incursionLock(town, inc.id);
  const lock = why ? el('div', { className: 'lockbox', text: `Locked: needs ${why}` }) : null;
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
