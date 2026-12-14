import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/jardin.ts';
import { enterRoam } from '../helpers/roam.ts';

// The stereoscope portrait in the Puerta ivy (gl/stereoscope.ts): its photograph is fetched only after the garden is
// ready (never in the first load), then the print wiggles into depth, or holds its middle view under reduced motion.

const mark = (page: Page): Promise<string | null> => page.evaluate(() => document.documentElement.dataset.portrait ?? null);

test('the portrait loads after the garden is ready, then wiggles', async ({ page, jardin }) => {
  await jardin.visit({ mode: 'garden' });
  await page.waitForFunction(() => window.__jardin !== undefined);
  // Noted as soon as the test API exists, seconds before the garden is ready.
  await page.evaluate(() => {
    const w = window as unknown as { __readyAt: number };
    w.__readyAt = -1;
    void window.__jardin?.ready.then(() => (w.__readyAt = performance.now()));
  });
  await expect.poll(() => mark(page), { timeout: 30000, message: 'the print arrives after ready' }).toBe('wiggle');
  const [readyAt, starts] = await page.evaluate(() => [
    (window as unknown as { __readyAt: number }).__readyAt,
    performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/portrait/guija.avif')).map((e) => e.startTime),
  ] as const);
  expect(readyAt, 'the garden was ready').toBeGreaterThan(0);
  expect(starts, 'fetched once').toHaveLength(1);
  expect(starts[0] ?? 0, 'nothing of the portrait joins the first load').toBeGreaterThan(readyAt);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('the portrait holds still', async ({ page, jardin }) => {
    await enterRoam(jardin);
    await expect.poll(() => mark(page), { timeout: 15000 }).toBe('still');
  });
});
