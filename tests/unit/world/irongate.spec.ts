import { expect, test } from '@playwright/test';
import { ironGateOf } from '../../../src/world/irongate.ts';

test('the iron gate carries its threshold y, which the shader counts the rails and their rust from', () => {
  const g = ironGateOf([-0.6, 0.6], -3);
  let low = Infinity;
  for (let i = 1; i < g.position.length; i += 3) low = Math.min(low, g.position[i]!);
  expect(g.hinge).toHaveLength(4);
  expect(Math.abs(low - g.hinge[3])).toBeLessThan(0.02);
});
