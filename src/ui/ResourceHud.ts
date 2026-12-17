// The 5 resources, always on screen. In town it shows the stash; during a run it shows what you've picked up
// so far (`pickup`). Any change to a number floats a +N / -N under its chip.
import { el } from './Hud';
import type { TownView } from './townApi';

export class ResourceHud {
  private root = el('div', { id: 'res-hud', className: 'ui' });
  private chips = new Map<string, { chip: HTMLElement; num: HTMLElement }>();
  private shown = new Map<string, number>();
  private run: Record<string, number> | null = null;
  /** UiRoot hooks run-only widgets (slots) here, so scenes only ever call setRun. */
  onRunChange: (active: boolean) => void = () => {};

  constructor(private town: TownView, parent: HTMLElement = document.body) {
    parent.appendChild(this.root);
    for (const r of town.meta.resources.values()) {
      const num = el('span', { className: 'num', text: '0' });
      const chip = el('div', { className: 'chip', style: { borderColor: `${r.color}88` } }, el('span', { className: 'gem', style: { background: r.color } }), num);
      chip.dataset.resource = r.id;
      chip.title = r.name;
      this.root.append(chip);
      this.chips.set(r.id, { chip, num });
    }
    town.onChange(() => this.sync());
    this.sync(true);
  }

  /** Switch to run view: counters start at 0 and count what's picked up. Pass null to go back to the stash. */
  setRun(active: boolean): void {
    this.run = active ? {} : null;
    this.root.classList.toggle('in-run', active);
    this.onRunChange(active);
    this.sync(true);
  }

  /** Called by the run when a pickup reaches the player. */
  pickup(resource: string, n = 1): void {
    if (!this.run) return;
    this.run[resource] = (this.run[resource] ?? 0) + n;
    this.sync();
  }

  /** Set the run's whole haul at once (what the run says it has picked up). Only changed numbers touch the DOM. */
  setHaul(totals: Readonly<Record<string, number>>): void {
    if (!this.run) return;
    let changed = false;
    for (const id of this.chips.keys()) {
      const v = totals[id] ?? 0;
      if ((this.run[id] ?? 0) !== v) {
        this.run[id] = v;
        changed = true;
      }
    }
    if (changed) this.sync();
  }

  runTotals(): Record<string, number> {
    return { ...(this.run ?? {}) };
  }

  private value(id: string): number {
    return this.run ? (this.run[id] ?? 0) : this.town.resource(id);
  }

  private sync(silent = false): void {
    for (const [id, c] of this.chips) {
      const v = this.value(id);
      const before = this.shown.get(id) ?? 0;
      c.num.textContent = String(v);
      if (!silent && v !== before) this.float(c.chip, v - before);
      this.shown.set(id, v);
    }
  }

  private float(chip: HTMLElement, delta: number): void {
    const d = el('span', { className: `delta ${delta > 0 ? 'gain' : 'loss'}`, text: `${delta > 0 ? '+' : ''}${delta}` });
    chip.append(d);
    chip.classList.add('pulse');
    setTimeout(() => chip.classList.remove('pulse'), 160);
    setTimeout(() => d.remove(), 1100);
  }
}
