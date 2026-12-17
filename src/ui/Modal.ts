// One modal shell for every panel. Esc (or E / the close button) closes it; Up/Down move between its buttons.
// While it's open, `blocking` is true so scenes ignore movement and interaction keys.
import { el } from './Hud';

const GRACE_MS = 150;

export class Modal {
  private root = el('div', { id: 'modal', className: 'ui' });
  private onClose: (() => void) | null = null;
  private closedAt = -Infinity;
  private renderFn: (() => HTMLElement) | null = null;

  constructor(parent: HTMLElement = document.body, private now: () => number = () => performance.now()) {
    parent.appendChild(this.root);
    this.root.addEventListener('mousedown', (e) => {
      if (e.target === this.root) this.close();
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  /** True while open and for a moment after, so the E that closed it doesn't re-trigger the interactable behind it. */
  get blocking(): boolean {
    return this.isOpen || this.now() - this.closedAt < GRACE_MS;
  }

  /** Show `render()`'s panel; call `refresh()` after data changes to rebuild it in place. */
  open(render: () => HTMLElement, onClose?: () => void): void {
    this.onClose = onClose ?? null;
    this.renderFn = render;
    this.refresh();
    this.root.classList.add('open');
    this.focusFirst();
  }

  /** Rebuild the panel, keeping scroll position and the focused button (matched by data-key). */
  refresh(): void {
    if (!this.renderFn) return;
    const old = this.root.firstElementChild as HTMLElement | null;
    const scroll = old?.scrollTop ?? 0;
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
    const panel = this.renderFn();
    this.root.replaceChildren(panel);
    panel.scrollTop = scroll;
    if (focusKey) this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('open');
    this.root.replaceChildren();
    this.renderFn = null;
    this.closedAt = this.now();
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  private focusFirst(): void {
    const first = this.root.querySelector<HTMLElement>('button:not(:disabled):not(.close)') ?? this.root.querySelector<HTMLElement>('button');
    first?.focus();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (e.code === 'Escape' || e.code === 'KeyE') {
      e.preventDefault();
      this.close();
    } else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault();
      const btns = [...this.root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      if (!btns.length) return;
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.code === 'ArrowDown' ? 1 : -1;
      btns[(i + step + btns.length) % btns.length]!.focus();
    }
  }
}

/** Panel frame: title row, body, close button. */
export function panelFrame(title: string, sub: string | null, body: HTMLElement[], onClose: () => void, extraClass = ''): HTMLElement {
  const close = el('button', { className: 'close', text: 'Close (Esc)' });
  close.type = 'button';
  close.addEventListener('click', onClose);
  return el(
    'div',
    { className: `panel ${extraClass}`.trim() },
    el('div', { className: 'head' }, el('h2', { text: title }), el('span', { className: 'lvl', text: sub ?? '' })),
    ...body,
    close,
  );
}
