import type { Vector2 } from 'three';
import { type Button, InputComponent } from './Input';

/**
 * Input driven by a brain instead of devices. A brain writes move/aim and
 * presses buttons; AI then goes through the same slots as the player.
 */
export class AIInput extends InputComponent {
  /** Called once per tick before edges are latched. */
  brain: ((ai: AIInput, dt: number) => void) | null = null;
  private holding = new Set<Button>();
  private taps = new Set<Button>();

  setMove(v: Vector2): void {
    this.axes.move.copy(v);
    if (this.axes.move.lengthSq() > 1) this.axes.move.normalize();
  }
  setAim(v: Vector2): void {
    if (v.lengthSq() > 1e-8) this.axes.aim.copy(v).normalize();
  }
  press(b: Button): void {
    this.holding.add(b);
  }
  release(b: Button): void {
    this.holding.delete(b);
  }
  /** Press and release within the same tick. */
  tap(b: Button): void {
    this.taps.add(b);
  }

  override update(dt: number): void {
    this.brain?.(this, dt);
    this.latch(this.holding, this.taps);
    this.taps.clear();
  }
}
