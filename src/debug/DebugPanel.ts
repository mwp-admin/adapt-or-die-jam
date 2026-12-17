import { el } from '../ui/Hud';

export interface DebugSection {
  title: string;
  /** Build the controls once. Return a function to refresh live readouts each tick, if any. */
  build(body: HTMLElement): (() => void) | void;
}

/**
 * In-game debug overlay, toggled with ` (Backquote) or opened with ?debug / ?dev / ?sandbox (?sandbox also starts in the germ arena).
 * Systems register sections (scene jump, give resources, unlock all, ...) instead of editing the panel.
 */
export class DebugPanel {
  private root = el('div', { id: 'debug', style: { display: 'none' } });
  private refreshers: (() => void)[] = [];
  private timer = 0;

  constructor(parent: HTMLElement = document.body, win: Window = window) {
    parent.appendChild(this.root);
    win.addEventListener('keydown', (e) => {
      if (e.code === 'Backquote') this.toggle();
    });
    const q = new URLSearchParams(win.location.search);
    if (q.has('debug') || q.has('dev') || q.has('sandbox')) this.toggle(true);
  }

  get open(): boolean {
    return this.root.style.display !== 'none';
  }

  toggle(force?: boolean): void {
    const open = force ?? !this.open;
    this.root.style.display = open ? 'block' : 'none';
    window.clearInterval(this.timer);
    if (open) this.timer = window.setInterval(() => this.refresh(), 200);
    if (open) this.refresh();
  }

  addSection(section: DebugSection): void {
    const body = el('div', { className: 'dbg-body' });
    this.root.append(el('div', { className: 'dbg-title', text: section.title }), body);
    const refresh = section.build(body);
    if (refresh) this.refreshers.push(refresh);
  }

  private refresh(): void {
    for (const r of this.refreshers) r();
  }
}

export function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { className: 'dbg-btn', text });
  b.addEventListener('click', onClick);
  return b;
}
