/**
 * HELP IS FOUND FROM SETTINGS, AND ME OPENS THE ASSISTANT, ON A REAL SCREEN (walk row 78: Help was found only by opening
 * the Onderling bot's contact). Settings → Help opens the Help circle, where the bot answers; Me → Assistant opens the
 * person's ongoing conversation (the "+" sheet). The Help circle is the help bot's conversation, so it opens with that
 * contact's head (its name, back to Contacten).
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/help-and-assistant.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

test('Settings → Help opens the Help circle; Me has no second door to the "+"', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });

  // Me has no Assistant door: the "+" button is the one way into the conversation (Frits 2026-11-16)
  await page.locator('.cc-persona-button__button').click();
  await expect(page.locator('.cc-profile__assistant')).toHaveCount(0);
  await page.locator('.cc-persona-panel .cc-window__close').click();

  // Settings → Help: the Help circle opens (its conversation, where the bot answers)
  await page.locator('.cc-persona-button__settings').click();
  await page.locator('.cc-settings__door-row--help').click();
  await expect(page.locator('.circle-view__composer-input'), 'a circle conversation opened').toBeVisible({ timeout: 20_000 });
  // it is the help bot's conversation, wearing that contact's head: its name, back to Contacten, no circle tabs
  await expect(page.locator('.circle-view__title')).toHaveText('Onderling');
  await expect(page.locator('.circle-view__back')).toHaveText(/Contact/);
  await expect(page.locator('.circle-view__tabs')).toHaveCount(0);
  expect(errs).toEqual([]);
});
