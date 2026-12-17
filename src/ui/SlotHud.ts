// Run HUD slots bottom right: Q = special skill, R = carried medicine. The run sets them and drives the fill
// (cooldown / remaining buff time); this file only shows them, so it has no idea what a skill or medicine is.
import { el } from './Hud';

export type SlotKey = 'special' | 'medicine';
export interface SlotShow {
  name: string;
  color?: string;
}

const KEYS: Record<SlotKey, string> = { special: 'Q', medicine: 'R' };

export class SlotHud {
  private root = el('div', { id: 'slot-hud', className: 'ui' });
  private slots = new Map<SlotKey, { box: HTMLElement; name: HTMLElement; fill: HTMLElement }>();

  constructor(parent: HTMLElement = document.body) {
    parent.appendChild(this.root);
    for (const k of Object.keys(KEYS) as SlotKey[]) {
      const name = el('span', { className: 'slot-name', text: 'Empty' });
      const fill = el('span', { className: 'slot-fill' });
      const box = el('div', { className: 'slot empty' }, fill, el('span', { className: 'slot-key', text: KEYS[k] }), name);
      box.dataset.slot = k;
      this.root.append(box);
      this.slots.set(k, { box, name, fill });
    }
    this.show(false);
  }

  /** Slots only exist during a run. */
  show(on: boolean): void {
    this.root.style.display = on ? 'flex' : 'none';
  }

  /** Put something in a slot, or null to empty it. */
  set(slot: SlotKey, what: SlotShow | null): void {
    const s = this.slots.get(slot)!;
    s.box.classList.toggle('empty', !what);
    s.name.textContent = what?.name ?? 'Empty';
    s.box.style.borderColor = what?.color ? `${what.color}cc` : '';
    s.fill.style.background = what?.color ?? '';
    this.fill(slot, 0);
  }

  /** 0 = nothing, 1 = full bar (a cooldown left, or a buff time left). */
  fill(slot: SlotKey, fraction: number): void {
    this.slots.get(slot)!.fill.style.height = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  }
}
