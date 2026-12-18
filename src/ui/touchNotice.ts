/** The game is desktop only (keyboard + mouse or gamepad): a touch device gets a card saying so instead of dead controls. */
export const TOUCH_NOTICE = 'Desktop only: keyboard + mouse or gamepad';

/** Touch-only device: the primary pointer is coarse and nothing finer is available. */
export function isTouchOnly(win: Pick<Window, 'matchMedia'> = window): boolean {
  const q = (s: string) => win.matchMedia?.(s).matches ?? false;
  return q('(pointer: coarse)') && !q('(any-pointer: fine)');
}

/** Shows the notice over the game on a touch device; returns the element, or null elsewhere. */
export function showTouchNotice(parent: HTMLElement = document.body, win: Pick<Window, 'matchMedia'> = window): HTMLElement | null {
  if (!isTouchOnly(win)) return null;
  const card = document.createElement('div');
  card.id = 'touch-notice';
  card.textContent = TOUCH_NOTICE;
  parent.appendChild(card);
  return card;
}
