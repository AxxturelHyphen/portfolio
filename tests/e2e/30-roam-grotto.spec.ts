import { expect, test, type Jardin } from '../helpers/jardin.ts';
import { enterRoam, roamAt, untilStill } from '../helpers/roam.ts';

// The grotto as a rock chamber under free roam (src/world/grotto.ts): a deep link sets the visitor down inside with the
// camera in the mouth; the visitor walks out to the Semillero and back in through the mouth, and the bed follows.
// Console errors fail every test (helpers/jardin.ts).

const bed = (j: Jardin): Promise<string | null> => j.withApi((api) => api.state().bed);
const camera = (j: Jardin): Promise<{ x: number; y: number; z: number }> => j.withApi((api) => api.camera());

test('roam grotto: the visitor stands in the chamber, walks out through the mouth and back in', async ({ page, jardin }) => {
  await enterRoam(jardin, '#/b/gruta');
  const at = await roamAt(jardin);
  expect(at.z, 'the visitor stands north of the back wall').toBeLessThan(-6.5);
  await expect.poll(async () => (await camera(jardin)).z, { message: 'the camera stands in the mouth' }).toBeLessThan(-6);
  await jardin.withApi((api) => api.walkTo(30.5, -2));
  await expect.poll(() => bed(jardin), { timeout: 15000 }).toBe('semillero');
  await untilStill(page);
  expect((await roamAt(jardin)).z, 'out in the garden').toBeGreaterThan(-5.5);
  await expect.poll(async () => (await camera(jardin)).z, { message: 'the follow camera is back' }).toBeGreaterThan(-2);
  await jardin.withApi((api) => api.walkTo(33.4, -8.6));
  await expect.poll(() => bed(jardin), { timeout: 15000 }).toBe('gruta');
  await untilStill(page);
  expect((await roamAt(jardin)).z, 'in the chamber again').toBeLessThan(-8);
});

test('roam grotto: a kick can go wide and leaves the score as it was; the counter and the ring stay out of the still at rest', async ({ page, jardin }) => {
  await enterRoam(jardin, '#/b/gruta');
  const game = page.locator('#proxies [data-gruta]');
  const ring = page.locator('#proxies [data-gruta-target]');
  const card = page.locator('[data-gruta-title]');
  await expect(page.locator('[data-gruta-score]'), 'no counter while it reads 0').toBeHidden();
  await expect(ring, 'the first-visit hint fades the ring out').toHaveCSS('opacity', '0', { timeout: 10000 });
  // The flytrap show (0.6 s settle and 5.5 s) ends within a frame or two of the 6 s hint, and a click during it only
  // skips the show (27-roam-boss), so the kick waits for it.
  await expect.poll(() => jardin.withApi((api) => api.boss()), { message: 'the flytrap show is over', timeout: 10000 }).toBe('idle');
  await game.evaluate((el) => el.setAttribute('data-kick', 'miss'));
  await ring.click();
  await expect(card, 'the miss says so').toHaveAttribute('data-on', '', { timeout: 6000 });
  await expect(card).toContainText('Wide!');
  await expect(ring).not.toHaveAttribute('data-busy', { timeout: 8000 });
  expect(await page.locator('[data-gruta-score]').textContent(), 'a miss scores nothing').toBe('0');
  await game.evaluate((el) => el.setAttribute('data-kick', 'hit'));
  await ring.click();
  await expect(page.locator('[data-gruta-score]'), 'the first goal hangs the counter').toHaveText('1', { timeout: 6000 });
  await expect(page.locator('[data-gruta-score]')).toBeVisible();
});
