import type { Vector3 } from 'three';

/**
 * Screen shake as trauma: `add(amount)` raises it, it decays linearly, and the
 * offset grows with trauma² so small hits barely move the view. `amount` is the
 * world-unit shake at full trauma (data: `shake.amount`, ~0.1 light .. 0.5 slam).
 */
export class CameraShake {
  /** Seconds for a full-strength shake to die out. */
  constructor(private decay = 0.35) {}

  private trauma = 0;
  private strength = 0;
  private t = 0;

  add(amount: number): void {
    // Bigger shakes win; repeated small ones don't pile up into a big one.
    this.strength = Math.max(this.strength * this.trauma, amount);
    this.trauma = 1;
  }

  get active(): boolean {
    return this.trauma > 0;
  }

  /** Writes this frame's offset (zero when idle). Real-time dt, so it plays during hitstop. */
  update(dt: number, out: Vector3): void {
    this.t += dt;
    if (this.trauma <= 0) return void out.set(0, 0, 0);
    this.trauma = Math.max(0, this.trauma - dt / this.decay);
    const k = this.strength * this.trauma * this.trauma;
    out.set(Math.sin(this.t * 91.3) * k, Math.sin(this.t * 77.7 + 1.3) * k * 0.6, Math.sin(this.t * 83.1 + 2.1) * k);
  }
}
