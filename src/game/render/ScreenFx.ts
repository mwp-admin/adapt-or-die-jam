import type { ScreenTuning } from '../../core/content/schema';

/** What the screen layer shows this frame. */
export interface ScreenValues {
  /** vignette opacity at the screen edge (0..1) */
  edge: number;
  /** colour fringe width in px (0 = none) */
  chroma: number;
  /** picture saturation (1 = untouched) */
  saturation: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Screen-space feedback for the player: a red edge vignette that flashes on every hit (bigger hit, stronger flash) plus a
 * brief colour fringe and desaturation, and a pulsing edge while HP is low. Data: data/tuning/screen.json.
 * The state is plain numbers (`values`), so it runs without a DOM; `ScreenOverlay` draws it.
 */
export class ScreenFx {
  private hurtAge = Infinity;
  private strength = 0;
  private hpFrac = 1;
  private phase = 0;

  constructor(private readonly look: () => ScreenTuning) {}

  /** The player took `amount` damage: flash the edge (and say how much it shakes the camera). Returns the camera shake to add. */
  hurt(amount: number): number {
    const h = this.look().hurt;
    const s = Math.min(1, amount / h.fullAt);
    // a hit while the last flash is still up refreshes it but never weakens it
    const now = this.hurtAge < h.duration ? this.strength * (1 - this.hurtAge / h.duration) : 0;
    this.strength = Math.max(now, lerp(h.min / h.peak, 1, s));
    this.hurtAge = 0;
    return h.shake * (0.5 + 0.5 * s);
  }

  /** The player's HP as a fraction (drives the low-HP pulse). */
  setHp(frac: number): void {
    this.hpFrac = Math.max(0, Math.min(1, frac));
  }

  update(dt: number): void {
    this.hurtAge += dt;
    const { lowHp } = this.look();
    if (this.hpFrac < lowHp.below && this.hpFrac > 0) {
      const k = 1 - this.hpFrac / lowHp.below;
      this.phase += dt * lerp(lowHp.hz[0], lowHp.hz[1], k) * Math.PI * 2;
    } else this.phase = 0;
  }

  /** Back to calm (a new run). */
  reset(): void {
    this.hurtAge = Infinity;
    this.strength = 0;
    this.hpFrac = 1;
    this.phase = 0;
  }

  values(): ScreenValues {
    const { hurt, lowHp } = this.look();
    const fade = (d: number): number => (this.hurtAge >= d ? 0 : 1 - this.hurtAge / d);
    let edge = hurt.peak * this.strength * fade(hurt.duration) ** 1.5;
    if (this.hpFrac < lowHp.below && this.hpFrac > 0) {
      const k = 1 - this.hpFrac / lowHp.below;
      const wave = 0.5 + 0.5 * Math.sin(this.phase);
      edge = Math.max(edge, lerp(lerp(lowHp.low[0], lowHp.low[1], k), lerp(lowHp.high[0], lowHp.high[1], k), wave));
    }
    return {
      edge,
      chroma: hurt.chroma.px * this.strength * fade(hurt.chroma.duration),
      saturation: lerp(1, hurt.desat.to, this.strength * fade(hurt.desat.duration)),
    };
  }
}

/** Draws a `ScreenFx` over the canvas (inside its parent, so the showcase's side panel stays clear): an edge-vignette div plus a saturation filter on `canvas`. */
export class ScreenOverlay {
  private readonly node = document.createElement('div');

  constructor(
    readonly fx: ScreenFx,
    private readonly canvas: HTMLElement,
    private readonly color: () => string,
    parent: HTMLElement = canvas.parentElement ?? document.body,
  ) {
    this.node.id = 'screen-fx';
    this.node.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:15;opacity:0;';
    parent.appendChild(this.node);
  }

  /** Call every frame after `fx.update`. */
  draw(): void {
    const v = this.fx.values();
    const c = this.color();
    this.node.style.opacity = String(v.edge);
    this.node.style.background = `radial-gradient(ellipse at center, transparent 42%, ${c} 135%)`;
    const a = Math.min(0.6, v.chroma / 10);
    this.node.style.boxShadow = v.chroma > 0.05 ? `inset ${v.chroma}px 0 ${v.chroma * 2}px -2px rgba(255,40,70,${a + 0.4}), inset ${-v.chroma}px 0 ${v.chroma * 2}px -2px rgba(40,220,255,${a + 0.4})` : '';
    this.canvas.style.filter = v.saturation < 0.995 ? `saturate(${v.saturation.toFixed(3)})` : '';
  }

  dispose(): void {
    this.canvas.style.filter = '';
    this.node.remove();
  }
}
