// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { rollDnaOffer, type DnaChoice } from '../meta';
import { dnaCards, dnaOfferPanel, type DnaLookup } from './DnaOffer';
import { Modal } from './Modal';
import { testTown } from './testTown';
import { UiRoot } from './UiRoot';

const lookup: DnaLookup = {
  adaptation: (id) => ({ name: `Name of ${id}`, desc: `Desc of ${id}`, risk: id === 'rk' ? 'risky' : 'safe', maxRank: id === 'multi' ? 3 : 1 }),
};
const key = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
const choices: DnaChoice[] = [
  { kind: 'adaptation', id: 'new1', rank: 1, upgrade: false },
  { kind: 'adaptation', id: 'multi', rank: 2, upgrade: true },
  { kind: 'special', id: 'engulf', rank: 1, upgrade: false },
];

describe('DNA offer cards', () => {
  it('rank-ups say "Rank up", specials say Q and use their blueprint name, risky is marked', () => {
    const t = testTown();
    const cards = dnaCards(t, [...choices, { kind: 'adaptation', id: 'rk', rank: 1, upgrade: false }], lookup);
    expect(cards[0]!.title).toBe('Name of new1');
    expect(cards[0]!.badge).toBe('New');
    expect(cards[1]!.badge).toBe('Rank up: 1 -> 2');
    expect(cards[2]!.badge).toBe('Special (Q)');
    expect(cards[2]!.title).toBe(t.meta.blueprints.get('engulf')!.name);
    expect(cards[3]!.risky).toBe(true);
  });

  it('falls back to a readable name when content has no entry', () => {
    const cards = dnaCards(testTown(), [{ kind: 'adaptation', id: 'spore_shot', rank: 1, upgrade: false }], { adaptation: () => undefined });
    expect(cards[0]!.title).toBe('Spore shot');
  });

  it('renders one button per card; clicking reports the choice', () => {
    const picked: DnaChoice[] = [];
    const p = dnaOfferPanel(dnaCards(testTown(), choices, lookup), (c) => picked.push(c));
    const btns = p.querySelectorAll<HTMLButtonElement>('[data-action="pick"]');
    expect(btns).toHaveLength(3);
    btns[2]!.click();
    expect(picked).toEqual([choices[2]]);
    expect(p.textContent).toContain('Pick 1 DNA');
  });
});

describe('UiRoot.openDnaOffer', () => {
  const ui = () => {
    document.body.replaceChildren();
    return new UiRoot(testTown());
  };

  it('is forced: Esc and E do not close it; key 2 picks and closes', () => {
    const u = ui();
    const picked: DnaChoice[] = [];
    expect(u.openDnaOffer(choices, lookup, (c) => picked.push(c))).toBe(true);
    expect(u.blocking).toBe(true);
    key('Escape');
    key('KeyE');
    expect(u.modal.isOpen).toBe(true);
    key('Digit2');
    expect(picked).toEqual([choices[1]]);
    expect(u.modal.isOpen).toBe(false);
    key('Digit1'); // listener is gone: nothing picks twice
    expect(picked).toHaveLength(1);
  });

  it('clicking the backdrop does not close it either', () => {
    const u = ui();
    u.openDnaOffer(choices, lookup, () => {});
    document.querySelector<HTMLElement>('#modal')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(u.modal.isOpen).toBe(true);
  });

  it('shows nothing for an empty offer', () => {
    const u = ui();
    expect(u.openDnaOffer([], lookup, () => {})).toBe(false);
    expect(u.modal.isOpen).toBe(false);
  });

  it('a normal modal opened afterwards closes with Esc again', () => {
    const m = new Modal(document.body);
    m.open(() => document.createElement('div'), undefined, { sticky: true });
    key('Escape');
    expect(m.isOpen).toBe(true);
    m.close();
    m.open(() => document.createElement('div'));
    key('Escape');
    expect(m.isOpen).toBe(false);
  });

  it('works with a real roll from the real town pools', () => {
    const t = testTown();
    const out = rollDnaOffer(t, { owned: [], maxRank: () => 2, rng: () => 0.9 });
    const cards = dnaCards(t, out, { adaptation: () => undefined });
    expect(cards.length).toBe(out.length);
    for (const c of cards) expect(c.title.length).toBeGreaterThan(0);
  });
});
