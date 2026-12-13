import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/jardin.ts';
import { enterRoam, untilStill } from '../helpers/roam.ts';

// The Estanque's mandala sundial (world/sundial.ts, gl/dial.ts): a prop slot of its own. Walking up to it focuses it
// and the disc spins up until the strobe locks into the loop; walking away eases it back to the still mandala.
// Tab reaches it, Enter opens nothing, and under reduced motion it keeps the still frame.

const SLOT = 'estanque/sundial';
const button = (page: Page) => page.locator(`#proxies button[data-slot="${SLOT}"]`);

test('walking up to the sundial spins its disc into the loop; walking away stills it; Enter opens nothing', async ({ page, jardin }) => {
  await enterRoam(jardin, '#/b/estanque');
  await expect(button(page)).toHaveCount(1);
  await expect(button(page)).toHaveAttribute('data-dial', 'still');
  await jardin.withApi((api) => api.walkTo(18.8, 1.15));
  await expect.poll(() => jardin.withApi((api) => api.state().slot), { timeout: 10000, message: 'proximity focuses the sundial' }).toBe(SLOT);
  await expect(button(page), 'the disc spins up').toHaveAttribute('data-dial', /turning|loop/, { timeout: 3000 });
  await expect(button(page), 'the strobe locks into the loop').toHaveAttribute('data-dial', 'loop', { timeout: 6000 });
  await untilStill(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  expect(await jardin.openDialogs(), 'the sundial opens no panel').toBe(0);
  expect(await jardin.withApi((api) => api.state().project)).toBeNull();
  await jardin.withApi((api) => api.walkTo(23.5, 1.2));
  await expect.poll(() => jardin.withApi((api) => api.state().slot), { timeout: 10000 }).not.toBe(SLOT);
  await expect(button(page), 'it eases down to the still mandala').toHaveAttribute('data-dial', 'still', { timeout: 8000 });
});

test('Tab reaches the sundial and focuses it', async ({ page, jardin }) => {
  await enterRoam(jardin, '#/b/estanque');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  let reached = false;
  for (let i = 0; i < 30 && !reached; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.slot ?? null);
    if (id === null) continue;
    // Each slot Tab reaches is focused (the visitor may walk to it first) before the next Tab.
    await expect.poll(() => jardin.withApi((api) => api.state().slot), { timeout: 10000, message: `${id} reached by Tab is focused` }).toBe(id);
    reached = id === SLOT;
  }
  expect(reached, 'Tab lands on the sundial').toBe(true);
  await expect(button(page)).toHaveAttribute('data-dial', 'loop', { timeout: 6000 });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('the focused sundial keeps its still frame and never turns', async ({ page, jardin }) => {
    await enterRoam(jardin, '#/b/estanque');
    await jardin.withApi((api, id) => api.send({ type: 'FOCUS', slot: id }), SLOT);
    await expect.poll(() => jardin.withApi((api) => api.state().slot)).toBe(SLOT);
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      seen.add((await button(page).getAttribute('data-dial')) ?? '');
      await page.waitForTimeout(150);
    }
    expect([...seen]).toEqual(['still']);
  });
});
