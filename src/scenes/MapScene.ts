import type { AppContext, Scene } from '../app/SceneManager';
import { BodyMap } from '../ui/BodyMap';

/** Body map: pix's image, a marker per incursion in data, a card, Go. The UI lives in src/ui/BodyMap; this scene just hosts it. */
export class MapScene implements Scene {
  readonly id = 'map' as const;
  readonly label = 'Body map';
  private ctx!: AppContext;
  private map: BodyMap | null = null;

  enter(ctx: AppContext): void {
    this.ctx = ctx;
    ctx.town.setFlag('mapOpened');
    ctx.ui.hud.setRun(false);
    this.map = new BodyMap(
      ctx.town,
      (incursion) => {
        ctx.ui.hud.setRun(true);
        ctx.go('run', { incursion });
      },
      () => ctx.go('town'),
    );
    document.body.appendChild(this.map.root);
  }

  update(): void {
    if (this.ctx.input.justPressed('Escape')) this.ctx.go('town');
  }

  render(): void {
    this.ctx.renderer.setClearColor('#0e1014');
    this.ctx.renderer.clear();
  }

  exit(): void {
    this.map?.destroy();
    this.map = null;
  }
}
