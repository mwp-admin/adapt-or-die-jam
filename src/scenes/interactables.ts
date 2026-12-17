export interface Interactable {
  id: string;
  /** Prompt text, shown as "E: <label>". */
  label: string;
  x: number;
  z: number;
  radius: number;
  onInteract: () => void;
}

/** The closest interactable whose radius contains the point, or null. */
export function nearestInteractable<T extends Interactable>(list: readonly T[], x: number, z: number): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const it of list) {
    const d = Math.hypot(x - it.x, z - it.z);
    if (d <= it.radius && d < bestD) {
      best = it;
      bestD = d;
    }
  }
  return best;
}
