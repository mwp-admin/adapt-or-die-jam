// Boss health bar: top centre, shown while a boss is alive. Listens to the boss's own `ch.events`
// (bossStart | bossHp | bossPhase | bossDead, payload {name, hp, max, phase}); knows nothing else about bosses.
import { el } from './Hud';

export interface BossStatusLike {
  name: string;
  hp: number;
  max: number;
  phase: number;
}

type BossEvent = 'bossStart' | 'bossHp' | 'bossPhase' | 'bossDead';

/** Anything with a typed `on` for the four boss events (a Character's `events`). */
export interface BossEventSource {
  on(type: BossEvent, cb: (s: BossStatusLike) => void): () => void;
}

export class BossBar {
  private root = el('div', { id: 'boss-bar', className: 'ui' });
  private nameEl = el('span', { className: 'boss-name' });
  private phaseEl = el('span', { className: 'boss-phase dim' });
  private fill = el('div', { className: 'boss-fill' });
  private offs: (() => void)[] = [];

  constructor(parent: HTMLElement = document.body) {
    this.root.append(
      el('div', { className: 'boss-head' }, this.nameEl, this.phaseEl),
      el('div', { className: 'boss-track' }, this.fill),
    );
    parent.appendChild(this.root);
    this.hide();
  }

  get visible(): boolean {
    return this.root.classList.contains('on');
  }

  /** Follow a boss. Replaces any boss already tracked. Returns a detach function. */
  track(source: BossEventSource): () => void {
    this.detach();
    this.offs = [
      source.on('bossStart', (s) => this.show(s)),
      source.on('bossHp', (s) => this.update(s)),
      source.on('bossPhase', (s) => {
        this.update(s);
        this.root.classList.remove('flash');
        void this.root.offsetWidth;
        this.root.classList.add('flash');
      }),
      source.on('bossDead', () => this.hide()),
    ];
    return () => this.detach();
  }

  detach(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.hide();
  }

  private show(s: BossStatusLike): void {
    this.root.classList.add('on');
    this.update(s);
  }

  private update(s: BossStatusLike): void {
    const frac = s.max > 0 ? Math.min(1, Math.max(0, s.hp / s.max)) : 0;
    this.nameEl.textContent = s.name;
    this.phaseEl.textContent = s.phase > 0 ? `Phase ${s.phase + 1}` : '';
    this.fill.style.width = `${(frac * 100).toFixed(1)}%`;
    this.root.dataset.phase = String(s.phase);
    this.root.dataset.hp = String(Math.round(s.hp));
  }

  private hide(): void {
    this.root.classList.remove('on', 'flash');
  }
}
