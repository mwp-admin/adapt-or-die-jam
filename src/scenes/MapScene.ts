import type { AppContext, Scene } from '../app/SceneManager';
import incursions from '../data/incursions.placeholder.json';
import { el } from '../ui/Hud';
import bodyMap from './body_map.layout.json';

/** Body map: pix's image with one marker per incursion; click one to start the run. DOM overlay, the canvas just clears dark. */
export class MapScene implements Scene {
  readonly id = 'map' as const;
  readonly label = 'Body map';
  private ctx!: AppContext;
  private root: HTMLElement | null = null;

  enter(ctx: AppContext): void {
    this.ctx = ctx;
    const stage = el('div', { className: 'stage', style: { background: bodyMap.background } });
    const img = el('img', { className: 'body' });
    img.src = `${import.meta.env.BASE_URL}${bodyMap.image}`;
    img.alt = 'Body map';
    img.draggable = false;
    stage.appendChild(img);

    for (const m of bodyMap.markers) {
      const inc = incursions.find((i) => i.id === m.incursion);
      if (!inc) continue;
      const marker = el(
        'button',
        { className: 'marker', style: { left: `${m.x * 100}%`, top: `${m.y * 100}%`, borderColor: m.color } },
        el('span', { className: 'dot', style: { background: m.color } }),
        el('span', { className: 'tip' }, el('b', { text: inc.name }), el('span', { text: `Pays: ${inc.pays}` }), el('span', { text: `Danger: ${'●'.repeat(inc.difficulty)}` })),
      );
      marker.dataset.incursion = inc.id;
      marker.addEventListener('click', () => ctx.go('run', { incursion: inc.id }));
      stage.appendChild(marker);
    }

    const back = el('button', { className: 'back', text: 'Back to town (Esc)' });
    back.addEventListener('click', () => ctx.go('town'));
    this.root = el('div', { id: 'map' }, el('h2', { text: 'Choose an incursion' }), stage, back);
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
