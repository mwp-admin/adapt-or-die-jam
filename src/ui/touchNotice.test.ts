import { describe, expect, it } from 'vitest';
import { TOUCH_NOTICE, isTouchOnly } from './touchNotice';

const win = (matches: Record<string, boolean>) => ({ matchMedia: (q: string) => ({ matches: matches[q] ?? false }) as MediaQueryList });

describe('touchNotice', () => {
  it('flags a coarse-only pointer', () => {
    expect(isTouchOnly(win({ '(pointer: coarse)': true }))).toBe(true);
  });
  it('not a desktop, nor a touch laptop with a mouse', () => {
    expect(isTouchOnly(win({}))).toBe(false);
    expect(isTouchOnly(win({ '(pointer: coarse)': true, '(any-pointer: fine)': true }))).toBe(false);
  });
  it('says what the owner asked for', () => {
    expect(TOUCH_NOTICE).toBe('Desktop only: keyboard + mouse or gamepad');
  });
});
