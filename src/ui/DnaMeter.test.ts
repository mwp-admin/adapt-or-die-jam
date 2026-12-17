// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DnaMeter } from './DnaMeter';
import { ResourceHud } from './ResourceHud';
import { testTown } from './testTown';

describe('DnaMeter', () => {
  it('is hidden until shown, then draws fill and counts', () => {
    const m = new DnaMeter(document.body);
    expect(m.visible).toBe(false);
    m.show(true);
    m.set({ fill: 0.5, taken: 0, collected: 4 });
    expect((document.querySelector('.dna-fill') as HTMLElement).style.width).toBe('50%');
    expect(document.querySelector('.dna-count')!.textContent).toBe('4');
    expect(document.querySelector('.dna-label')!.textContent).toBe('DNA');
    m.set({ fill: 1, taken: 2, collected: 9 });
    expect(document.querySelector('#dna-meter')!.classList.contains('full')).toBe(true);
    expect(document.querySelector('.dna-label')!.textContent).toContain('2 picked');
    m.set({ fill: 7, taken: 2, collected: 9 });
    expect((document.querySelector('.dna-fill') as HTMLElement).style.width).toBe('100%');
  });
});

describe('ResourceHud.setHaul', () => {
  it('shows the run haul and ignores it in town', () => {
    const t = testTown();
    const hud = new ResourceHud(t, document.body);
    const [first] = [...t.meta.resources.keys()];
    hud.setHaul({ [first!]: 5 });
    expect(hud.runTotals()).toEqual({});
    hud.setRun(true);
    hud.setHaul({ [first!]: 5, unknown: 3 });
    expect(hud.runTotals()[first!]).toBe(5);
    expect(document.querySelector(`[data-resource="${first}"] .num`)!.textContent).toBe('5');
    hud.setRun(false);
  });
});
