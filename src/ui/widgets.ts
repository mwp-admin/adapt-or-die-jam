// Small shared DOM pieces so every panel looks the same: cost chips, buttons, section headings.
import { costRows, resourceName } from './format';
import { el } from './Hud';
import type { Cost, TownView } from './townApi';

export function gem(town: TownView, resource: string): HTMLElement {
  return el('span', { className: 'gem', style: { background: town.meta.resources.get(resource)?.color ?? '#888' } });
}

/** Cost chips "Iron 3/15": red when you can't cover it. `owned` false shows just the price (for costs already paid). */
export function costChips(town: TownView, cost: Cost): HTMLElement {
  const box = el('div', { className: 'costs' });
  const rows = costRows(town, cost);
  if (!rows.length) box.append(el('span', { className: 'dim', text: 'Free' }));
  for (const r of rows) {
    const chip = el('span', { className: `cost${r.short ? ' short' : ''}` }, gem(town, r.id), `${resourceName(town, r.id)} ${r.have}/${r.need}`);
    chip.dataset.resource = r.id;
    box.append(chip);
  }
  return box;
}

export function button(text: string, onClick: () => void, opts: { primary?: boolean; disabled?: boolean; on?: boolean; key?: string } = {}): HTMLButtonElement {
  const b = el('button', { className: `btn${opts.primary ? ' primary' : ''}${opts.on ? ' on' : ''}`, text });
  b.type = 'button';
  b.disabled = opts.disabled ?? false;
  if (opts.key) b.dataset.key = opts.key;
  b.addEventListener('click', onClick);
  return b;
}

export const heading = (text: string): HTMLElement => el('h3', { text });
