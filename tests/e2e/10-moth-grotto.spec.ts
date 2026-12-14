import type { Page } from '@playwright/test';
import { expect, PROJECTS, test } from '../helpers/jardin.ts';
import { untilCameraStill, untilStill } from '../helpers/roam.ts';

// Flow 10: the moth and the grotto easter egg (spec 16) never block opening or closing a project, and the egg
// scores with mouse, keyboard and touch. Garden only. The selectors below are the contract the world builder is asked
// to honour (ARCH 2.8, behaviours/gruta.ts); P1 adjusts them in this one block if they differ.

const GRUTA = {
  target: '#proxies [data-gruta-target]',
  score: '[data-gruta-score]',
} as const;

// A tap while the flytrap show plays only skips it (27-roam-boss), so the game is tried until a hit counts.
const score = async (page: Page): Promise<number> =>
  Number(((await page.locator(GRUTA.score).textContent()) ?? '0').replace(/\D/g, '') || 0);

test('flow 10 garden: the moth never blocks opening or closing a project', async ({ page, jardin }) => {
  const p = PROJECTS[0];
  if (p === undefined) return;
  await jardin.visit({ mode: 'garden' });
  await jardin.goto(`#/b/${p.bed}`, true);
  for (let i = 0; i < 5; i++) {
    await jardin.withApi((api) => api.send({ type: 'BLUR' })); // the moth may be circling or landed on a flower
    await jardin.goto(`#/p/${p.id}`);
    await jardin.expectOpen(p);
    await page.keyboard.press('Escape');
    await jardin.settled();
    expect(await jardin.openDialogs()).toBe(0);
  }
});

test('flow 10 garden: the grotto game never blocks a project and scores with the mouse', async ({ page, jardin }) => {
  const p = PROJECTS[0];
  if (p === undefined) return;
  await jardin.visit({ mode: 'garden' });
  await jardin.goto('#/b/gruta');
  const before = await score(page);
  await expect.poll(async () => {
    await page.locator(GRUTA.target).first().click();
    return score(page);
  }).toBeGreaterThan(before);
  await jardin.goto(`#/p/${p.id}`); // leaving mid-game must work
  await jardin.expectOpen(p);
  await page.keyboard.press('Escape');
  await jardin.settled();
  expect(await jardin.openDialogs()).toBe(0);
});

test('flow 10 garden: the grotto game scores with the keyboard, answers a press mid-push and shows the intertitle', async ({ page, jardin, isMobile }) => {
  test.skip(isMobile, 'keyboard profiles only');
  await jardin.visit({ mode: 'garden' });
  await jardin.goto('#/b/gruta');
  const ring = page.locator(GRUTA.target).first();
  const before = await score(page);
  await ring.focus();
  await expect.poll(async () => {
    await page.keyboard.press('Enter');
    return ring.evaluate((el) => el.hasAttribute('data-busy'));
  }, { message: 'Enter starts a push and the ring shows it is busy' }).toBe(true);
  await page.keyboard.press('Space'); // a press mid-push is answered (the car hops), not queued
  await expect(page.locator('[data-gruta-title][data-on]'), 'the goal shows the intertitle').toBeVisible();
  await expect.poll(() => score(page)).toBe(before + 1);
  await expect(ring, 'the game comes back to rest').not.toHaveAttribute('data-busy', { timeout: 8000 });
  await expect(ring).toBeFocused();
});

test('flow 10 garden: the grotto game scores with touch', async ({ page, jardin, isMobile }) => {
  test.skip(!isMobile, 'touch profiles only');
  await jardin.visit({ mode: 'garden' });
  await jardin.goto('#/b/gruta');
  const before = await score(page);
  await expect.poll(async () => {
    await page.locator(GRUTA.target).first().tap();
    return score(page);
  }).toBeGreaterThan(before);
});

test('flow 10 garden: dragging the car pushes the ball through the arch, nothing walks or turns', async ({ page, jardin, isMobile }) => {
  await jardin.visit({ mode: 'garden' });
  await jardin.goto('#/b/gruta');
  const ring = page.locator(GRUTA.target).first();
  const car = page.locator('#proxies [data-gruta-car]').first();
  const view = (): Promise<string> => jardin.withApi((api) => JSON.stringify([api.roam(), (api.camera() as unknown as { yaw: number }).yaw.toFixed(2)]));
  const cdp = isMobile ? await page.context().newCDPSession(page) : null;
  const before = await score(page);
  // The deep link walks the visitor in and the follow camera settles behind: the view is taken once both are still.
  await untilStill(page);
  await untilCameraStill(page);
  const still = await view();
  await expect.poll(async () => {
    await expect(ring).not.toHaveAttribute('data-busy', { timeout: 8000 });
    const a = await car.boundingBox();
    const b = await ring.boundingBox();
    if (a === null || b === null) return -1;
    // From the car's middle through the ball and on, in a quick throw.
    const x = a.x + a.width / 2;
    const y = a.y + a.height / 2;
    const dx = (b.x + b.width / 2 - x) / 4;
    const dy = (b.y + b.height / 2 - y) / 4;
    if (cdp !== null) {
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', i: number) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * i, y: y + dy * i, id: 1 }],
      });
      await touch('touchStart', 0);
      for (let i = 1; i <= 10; i++) await touch('touchMove', i);
      await touch('touchEnd', 10);
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(x + dx * i, y + dy * i);
      await page.mouse.up();
    }
    return score(page);
  }, { timeout: 20000 }).toBeGreaterThan(before);
  expect(await view(), 'a drag on the car neither steers the visitor nor orbits the camera').toBe(still);
});
