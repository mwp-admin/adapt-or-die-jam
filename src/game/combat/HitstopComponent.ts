import { Component, type Character } from '../../core';

/**
 * Per-character freeze (never global time). `stepCharacter` skips the whole
 * character's update while frozen, so its action, physics and AI all hold.
 */
export class HitstopComponent extends Component {
  remaining = 0;

  /** Longer freezes win; they never stack up past the longest one. */
  freeze(time: number): void {
    this.remaining = Math.max(this.remaining, time);
  }
}

/** Advance one character by a fixed step, honouring hitstop. */
export function stepCharacter(ch: Character, dt: number): void {
  const stop = ch.find(HitstopComponent);
  if (stop && stop.remaining > 0) {
    stop.remaining = Math.max(0, stop.remaining - dt);
    return;
  }
  ch.update(dt);
}
