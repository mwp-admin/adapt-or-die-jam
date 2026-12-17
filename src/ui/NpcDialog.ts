// The dying cell's three lines. E, Space, Enter or a click advances; after the last line `onDone` runs once.
import { el } from './Hud';
import intro from './npc.intro.json';

export class NpcDialog {
  private root = el('div', { id: 'dialog', className: 'ui' });
  private who = el('div', { className: 'who' });
  private line = el('div', { className: 'line' });
  private more = el('div', { className: 'more' });
  private index = 0;
  private onDone: (() => void) | null = null;
  private openedAt = 0;

  constructor(parent: HTMLElement = document.body, private lines: readonly string[] = intro.lines, private speaker = intro.speaker) {
    const box = el('div', { className: 'box' }, this.who, this.line, this.more);
    box.addEventListener('click', () => this.advance());
    this.root.append(box);
    parent.appendChild(this.root);
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this.advance();
      } else if (e.code === 'Escape') {
        this.finish();
      }
    });
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  /** The E that opened the dialog must not also advance it, so advancing waits a beat. */
  private get ready(): boolean {
    return performance.now() - this.openedAt > 200;
  }

  start(onDone: () => void): void {
    this.index = 0;
    this.onDone = onDone;
    this.openedAt = performance.now();
    this.root.classList.add('open');
    this.show();
  }

  private show(): void {
    this.who.textContent = this.speaker;
    this.line.textContent = this.lines[this.index] ?? '';
    this.more.textContent = `${this.index + 1}/${this.lines.length}  ·  E to continue`;
  }

  private advance(): void {
    if (!this.ready) return;
    if (this.index + 1 < this.lines.length) {
      this.index++;
      this.show();
    } else {
      this.finish();
    }
  }

  /** Close now (Esc, or a scene change); counts as done. */
  finish(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('open');
    const cb = this.onDone;
    this.onDone = null;
    cb?.();
  }
}
