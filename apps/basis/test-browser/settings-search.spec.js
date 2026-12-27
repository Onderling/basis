/**
 * "FIND A SETTING" (all-tabs slice F): the field at the top of the settings home searches what the manifest declares
 * as settings, in the app's language; a result opens the page that holds the row, with the row in view and marked;
 * nothing found is one quiet line; an empty field is the home as it was.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/settings-search.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(120_000);

test('Find a setting: a result opens its group at the row, marked; no match is one line; empty is the home', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.cc-persona-button__button')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 60_000 });

  await page.locator('.cc-persona-button__settings').click();
  const field = page.locator('input.cc-settings-search');
  await expect(field, 'the field stands at the top of the home').toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.cc-settings__group--appearance')).toBeVisible();

  // nothing found: one quiet line, the bands gone
  await field.fill('zzqqx');
  await expect(page.locator('.cc-settings-search__none')).toHaveCount(1);
  await expect(page.locator('.cc-settings__group--appearance')).toBeHidden();

  // empty again: the home as it was
  await field.fill('');
  await expect(page.locator('.cc-settings__group--appearance')).toBeVisible();
  await expect(page.locator('.cc-settings-search__results')).toBeHidden();

  // by a declared keyword both languages hold ("Nederlands"): the language section, opened in Appearance and marked
  await field.fill('NEDERLANDS');
  const first = page.locator('.cc-settings-search__result').first();
  await expect(first).toHaveAttribute('data-id', 'appearance/language');
  await first.click();
  const sec = page.locator('[data-section="language"]');
  await expect(sec).toBeVisible({ timeout: 15_000 });
  await expect(sec, 'the found row is marked').toHaveClass(/is-settings-found/);
  await expect(sec, 'the mark is brief').not.toHaveClass(/is-settings-found/, { timeout: 5_000 });
  await expect(sec).toBeInViewport();

  expect(errs).toEqual([]);
});
