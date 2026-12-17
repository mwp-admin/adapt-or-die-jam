import type { AppContext, Scene } from '../app/SceneManager';
import incursions from '../data/incursions.placeholder.json';
import { el } from '../ui/Hud';

/** Body map: pick an incursion. DOM overlay for now; the canvas just clears dark. */
export class MapScene implements Scene {
  readonly id = 'map' as const;
  readonly label = 'Body map';
  private ctx!: AppContext;
  private root: HTMLElement | null = null;

  enter(ctx: AppContext): void {
    this.ctx = ctx;
    const list = el('div', { className: 'cards' });
    for (const inc of incursions) {
      const card = el(
        'button',
        { className: 'card', style: { borderColor: inc.tint } },
        el('b', { text: inc.name }),
        el('span', { text: `Pays: ${inc.pays}` }),
        el('span', { text: `Danger: ${'●'.repeat(inc.difficulty)}` }),
      );
      card.dataset.incursion = inc.id;
      card.addEventListener('click', () => ctx.go('run', { incursion: inc.id }));
      list.appendChild(card);
    }
    const back = el('button', { className: 'back', text: 'Back to town (Esc)' });
    back.addEventListener('click', () => ctx.go('town'));
    this.root = el('div', { id: 'map' }, el('h2', { text: 'Choose an incursion' }), list, back);
    document.body.appendChild(this.root);
  }

  update(): void {
    if (this.ctx.input.justPressed('Escape')) this.ctx.go('town');
  }

  render(): void {
    this.ctx.renderer.setClearColor('#0e1014');
    this.ctx.renderer.clear();
  }

  exit(): void {
    this.root?.remove();
    this.root = null;
  }
}
