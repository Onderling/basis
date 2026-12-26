/**
 * Circles has ONE "+ Add" (Frits 2026-12-23: the two stacked header buttons sat awkwardly; design agreed 2026-12-24):
 * it opens a window with "Make a circle" and "I have an invitation", each with its line; with no circle yet the two
 * stand in the empty list itself. "Make a circle" from there opens the wizard.
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/circles-one-add.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

test('the empty list shows the two choices; "+ Add" opens the same two in a window; ✕ closes it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-tab="circles"]').first().click();
  const head = page.locator('.circle-launcher .cc-list-head');
  await expect(head.locator('button')).toHaveCount(1);
  await expect(head.locator('.circle-launcher__add')).toBeVisible();
  // a fresh device has no circle: the choices stand in the list
  await expect(page.locator('.circle-launcher__add-rows .cc-add__row--new')).toBeVisible();
  await expect(page.locator('.circle-launcher__add-rows .cc-add__row--join')).toBeVisible();

  await head.locator('.circle-launcher__add').click();
  const win = page.locator('[data-testid="add-window-circles"]');
  await expect(win).toBeVisible();
  await expect(win.locator('.cc-row__label')).toHaveCount(2);
  await expect(win.locator('.cc-row__sub')).toHaveCount(2);
  await win.locator('.cc-window__close').click();
  await expect(win).toHaveCount(0);

  await head.locator('.circle-launcher__add').click();
  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);

  // Make a circle from the list opens the wizard
  await page.locator('.circle-launcher__add-rows .cc-add__row--new').click();
  await expect(page.locator('.cc-wizard-input:visible').first()).toBeVisible({ timeout: 15_000 });
});
