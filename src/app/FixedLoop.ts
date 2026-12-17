/**
 * Fixed-timestep accumulator. Call advance() with real frame time; it runs
 * step() at a fixed rate and returns alpha (0..1) for render interpolation.
 */
export class FixedLoop {
  readonly dt: number;
  private acc = 0;

  constructor(
    hz: number,
    private step: (dt: number) => void,
    private maxSteps = 5,
  ) {
    this.dt = 1 / hz;
  }

  advance(frameSeconds: number): number {
    this.acc += Math.max(0, frameSeconds);
    let steps = 0;
    while (this.acc >= this.dt && steps < this.maxSteps) {
      this.step(this.dt);
      this.acc -= this.dt;
      steps++;
    }
    // Dropped time after a long stall (tab switch) instead of spiralling.
    if (steps === this.maxSteps) this.acc = Math.min(this.acc, this.dt);
    return this.acc / this.dt;
  }
}
