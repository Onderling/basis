/**
 * THE PERSONA BUTTON SAYS "CONNECTED" WHEN THE RELAY IS UP, WITHOUT A TAB CHANGE. After a cold start the button's first
 * read comes before the relay socket opens; it said "not connected" until the person moved to another tab (the phone
 * walk of 2026-12-29). Now it hears the agent's relay change and repaints.
 *
 *   PEER_TEST_PORT=5291 PEER_TEST_RELAY=ws://127.0.0.1:8813 npx playwright test test-browser/walk-persona-connected.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

test('the persona button turns connected once the relay answers, with no tab change', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const button = page.locator('.cc-persona-button__button');
  await expect(button).toBeVisible();
  await expect(button, 'the button says connected without a tab change').toHaveAttribute('aria-label', /available, connected/, { timeout: 30_000 });
  expect(errs).toEqual([]);
});
