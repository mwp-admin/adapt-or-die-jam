import { expect, it } from 'vitest';
import { nearestInteractable } from './interactables';

const mk = (id: string, x: number, z: number, radius: number) => ({ id, label: id, x, z, radius, onInteract: () => {} });

it('picks the closest interactable in range, else null', () => {
  const list = [mk('a', 0, 0, 3), mk('b', 2, 0, 3)];
  expect(nearestInteractable(list, 1.8, 0)?.id).toBe('b');
  expect(nearestInteractable(list, 0.5, 0)?.id).toBe('a');
  expect(nearestInteractable(list, 20, 20)).toBeNull();
});
