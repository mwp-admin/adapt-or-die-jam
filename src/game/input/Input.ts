import { Vector2 } from 'three';
import { Component } from '../../core';

export const BUTTONS = ['jump', 'dash', 'primary', 'secondary', 'special'] as const;
export type Button = (typeof BUTTONS)[number];
export type Axis = 'move' | 'aim';

/**
 * What every character reads, player or AI. Axes are WORLD-space XZ
 * (x = world X, y = world Z): camera-relative conversion happens in PlayerInput.
 * move: length 0..1. aim: unit direction from the character (never zero).
 * down/up are true for exactly one tick.
 */
export abstract class InputComponent extends Component {
  protected readonly axes: Record<Axis, Vector2> = { move: new Vector2(), aim: new Vector2(0, 1) };
  private heldSet = new Set<Button>();
  private pressed = new Set<Button>();
  private released = new Set<Button>();

  axis(a: Axis): Vector2 {
    return this.axes[a];
  }
  down(b: Button): boolean {
    return this.pressed.has(b);
  }
  held(b: Button): boolean {
    return this.heldSet.has(b);
  }
  up(b: Button): boolean {
    return this.released.has(b);
  }

  /** Subclasses report this tick's raw state; edges are derived here. */
  protected latch(nowHeld: ReadonlySet<Button>, tappedSinceLastTick: ReadonlySet<Button>): void {
    this.pressed.clear();
    this.released.clear();
    for (const b of BUTTONS) {
      const was = this.heldSet.has(b);
      const is = nowHeld.has(b);
      const tapped = tappedSinceLastTick.has(b);
      if ((is && !was) || tapped) this.pressed.add(b);
      if ((!is && was) || (tapped && !is)) this.released.add(b);
    }
    this.heldSet = new Set(nowHeld);
  }
}
