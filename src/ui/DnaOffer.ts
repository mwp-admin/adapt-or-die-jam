// The in-run DNA offer: 1 of up to 3 cards, forced choice (no Esc). Keys 1-3 or click.
// Pure view: it gets rex's `DnaChoice`s (src/meta/dna.ts) and a lookup for names, so it knows no adaptation or skill ids.
import type { DnaChoice } from '../meta/dna';
import { el } from './Hud';
import type { TownView } from './townApi';

/** What the panel needs to know about an adaptation (core content: `AdaptationDef`). */
export interface DnaAdaptationInfo {
  name: string;
  desc: string;
  risk?: 'safe' | 'risky';
  maxRank: number;
}
export interface DnaLookup {
  adaptation(id: string): DnaAdaptationInfo | undefined;
}

export interface DnaCard {
  choice: DnaChoice;
  title: string;
  /** "NEW", "RANK UP 1 -> 2", "SPECIAL (Q)" */
  badge: string;
  desc: string;
  risky: boolean;
}

/** Turn choices into display cards. Specials are described by their blueprint (the Adaptation Lab entry that unlocked them). */
export function dnaCards(town: TownView, choices: readonly DnaChoice[], lookup: DnaLookup): DnaCard[] {
  return choices.map((choice) => {
    if (choice.kind === 'special') {
      const bp = [...town.meta.blueprints.values()].find((b) => b.special === choice.id);
      return { choice, title: bp?.name ?? prettify(choice.id), badge: 'Special (Q)', desc: bp?.text ?? '', risky: false };
    }
    const info = lookup.adaptation(choice.id);
    const max = info?.maxRank ?? choice.rank;
    const rank = max > 1 ? ` (rank ${choice.rank}/${max})` : '';
    return {
      choice,
      title: info?.name ?? prettify(choice.id),
      badge: choice.upgrade ? `Rank up: ${choice.rank - 1} -> ${choice.rank}` : `New${rank}`,
      desc: info?.desc ?? '',
      risky: info?.risk === 'risky',
    };
  });
}

const prettify = (id: string) => id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function dnaOfferPanel(cards: readonly DnaCard[], onPick: (choice: DnaChoice) => void): HTMLElement {
  const row = el('div', { className: 'dna-cards' });
  cards.forEach((c, i) => {
    const b = el('button', { className: `dna-card${c.choice.kind === 'special' ? ' special' : ''}${c.risky ? ' risky' : ''}${c.choice.upgrade ? ' upgrade' : ''}` });
    b.type = 'button';
    b.dataset.key = `dna:${c.choice.id}`;
    b.dataset.action = 'pick';
    b.dataset.kind = c.choice.kind;
    b.append(
      el('span', { className: 'dna-badge', text: c.badge }),
      el('span', { className: 'dna-title', text: c.title }),
      el('span', { className: 'dna-desc', text: c.desc }),
      ...(c.risky ? [el('span', { className: 'dna-risk', text: 'Risky' })] : []),
      el('span', { className: 'dna-num', text: String(i + 1) }),
    );
    b.addEventListener('click', () => onPick(c.choice));
    row.append(b);
  });
  return el(
    'div',
    { className: 'panel dna' },
    el('div', { className: 'head' }, el('h2', { text: 'Adapt' }), el('span', { className: 'lvl', text: 'Pick 1 DNA' })),
    row,
    el('div', { className: 'hint', text: '1-3 or click to pick. Gone when the run ends.' }),
  );
}
