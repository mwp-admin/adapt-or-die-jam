import { expect, it } from 'vitest';
import { buildLabel } from './build';

it('formats the on-screen build label', () => {
  expect(buildLabel({ number: '12', commit: 'abc1234' })).toBe('build #12 · abc1234');
});
