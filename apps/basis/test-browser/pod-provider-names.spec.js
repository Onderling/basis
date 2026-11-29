/**
 * THE POD PROVIDERS ARE NAMED ON THE REAL WEB APP. The web reads the ONE provider list (the package's `issuers.js`,
 * entries named by `label`); a field read by its old name paints nothing useful while every unit test stays green. So
 * this opens the pod field in the settings and reads the names its suggestion list carries.
 *
 *   npx playwright test --project=no-relay test-browser/pod-provider-names.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

test('the pod field offers the providers by their names', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.cc-persona-button__button')).toBeVisible({ timeout: 30_000 });
  await page.locator('.cc-persona-button__settings').click();

  // the pod field sits in one of the settings groups: open each until it shows
  const field = page.locator('[data-role="pod-issuer"]');
  const groups = await page.locator('.cc-settings__group').evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith('cc-settings__group--'))));
  for (const g of groups) {
    if (await field.count()) break;
    await page.locator(`.${g}`).click();
    await page.waitForTimeout(400);
    if (await field.count()) break;
    const back = page.locator('.cc-mydata__back, [data-role="back"]').first();
    if (await back.count()) await back.click(); else { await page.locator('.cc-persona-button__settings').click(); }
    await page.waitForTimeout(300);
  }
  await expect(field, 'the pod field in the settings').toHaveCount(1);

  const labels = await page.locator('#cc-pod-issuers option').evaluateAll((os) => os.map((o) => o.label));
  expect(labels.length, 'the suggestion list holds the providers').toBeGreaterThanOrEqual(3);
  for (const l of labels) {
    expect(l, 'a name, not an address').not.toMatch(/^https?:\/\//);
    expect(l).not.toMatch(/undefined|null/);
  }
  expect(labels).toContain('SolidCommunity.net');
  expect(errs).toEqual([]);
});
