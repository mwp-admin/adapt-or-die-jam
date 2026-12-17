// Run-end summary: what you collected, what you keep, what the boss added.
import { costText, prettyId, resourceName } from './format';
import { el } from './Hud';
import { panelFrame } from './Modal';
import type { Cost, RunReward, TownView } from './townApi';
import { button } from './widgets';

export interface SummaryInput {
  won: boolean;
  incursionName: string;
  /** What the run picked up, before the keep rule. */
  collected: Cost;
  reward: RunReward;
}

export function runSummaryPanel(town: TownView, s: SummaryInput, onContinue: () => void): HTMLElement {
  const line = (k: string, v: string) => el('div', { className: 'line' }, el('span', { className: 'dim', text: k }), el('span', { text: v }));
  const lines: HTMLElement[] = [
    line('Collected in the run', costText(town, s.collected)),
    line(s.won ? 'Kept (100%)' : 'Kept (death: half, rounded down)', costText(town, s.reward.kept)),
  ];
  if (Object.keys(s.reward.boss).length) lines.push(line('Boss loot', costText(town, s.reward.boss)));
  if (Object.keys(s.reward.produced).length) lines.push(line('Produced at home', costText(town, s.reward.produced)));
  const found = (s.reward.blueprints ?? []).map((id) => town.meta.blueprints.get(id)?.name ?? prettyId(id));
  if (found.length) lines.push(line('Blueprints found', found.join(', ')));
  const total = Object.entries(s.reward.total);
  lines.push(el('div', { className: 'line' }, el('b', { text: 'Added to your stash' }), el('b', { className: 'good', text: total.length ? total.map(([id, n]) => `+${n} ${resourceName(town, id)}`).join('  ') : 'Nothing' })));

  const cont = button('Back to town', onContinue, { primary: true, key: 'continue' });
  cont.dataset.action = 'continue';
  const panel = panelFrame(s.won ? 'Victory' : 'You died', s.incursionName, [...lines, cont], onContinue, 'summary');
  panel.querySelector('h2')!.className = `title ${s.won ? 'win' : 'lose'}`;
  return panel;
}
