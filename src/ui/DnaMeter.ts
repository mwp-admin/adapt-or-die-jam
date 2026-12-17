// Run HUD: the DNA meter, a thin bar bottom centre. It fills toward the next 1-of-3 pick; the run feeds it
// `{fill, taken, collected}` every tick and this file only draws changes, so it has no idea where DNA comes from.
import { el } from './Hud';

export interface DnaMeterState {
  fill: number;
  taken: number;
  collected: number;
}

export class DnaMeter {
  private root = el('div', { id: 'dna-meter', className: 'ui' });
  private fillEl = el('div', { className: 'dna-fill' });
  private label = el('span', { className: 'dna-label', text: 'DNA' });
  private count = el('span', { className: 'dna-count', text: '0' });
  private last = '';

  constructor(parent: HTMLElement = document.body) {
    this.root.append(el('div', { className: 'dna-head' }, this.label, this.count), el('div', { className: 'dna-track' }, this.fillEl));
    parent.appendChild(this.root);
    this.show(false);
  }

  /** The meter only exists during a run. */
  show(on: boolean): void {
    this.root.style.display = on ? 'block' : 'none';
    if (!on) this.last = '';
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  set(s: DnaMeterState): void {
    const key = `${s.fill.toFixed(3)}|${s.taken}|${s.collected}`;
    if (key === this.last) return;
    this.last = key;
    const f = Math.min(1, Math.max(0, s.fill));
    this.fillEl.style.width = `${Math.round(f * 100)}%`;
    this.root.classList.toggle('full', f >= 1);
    this.count.textContent = `${s.collected}`;
    this.label.textContent = s.taken > 0 ? `DNA  ·  ${s.taken} picked` : 'DNA';
  }
}
