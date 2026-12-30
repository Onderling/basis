/**
 * Contacten has ONE add button (Frits 2026-11-20): what is pasted says what it is. It opens the "+ Add" window (Frits
 * 2026-12-23: a window, not a prompt box): the field and one "Add", grey until something is pasted. A bot's peer address
 * is asked about first, by its name, and nothing is added before the yes; a "no" adds nothing.
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/contacts-one-add.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

const ADDR = `${'Q'.repeat(43)}|Proefbot`;

async function openContacts(page) {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('[data-tab="contacten"]').first().click();
  await expect(page.locator('.cc-contacts__add')).toHaveCount(1);
}

/** "+ Add", then the text in the window's field and its "Add" (grey until then). No prompt box. */
async function pasteInWindow(page, text) {
  await page.locator('.cc-contacts__add').click();
  const win = page.locator('[data-testid="add-window-contacts"]');
  await expect(win).toBeVisible();
  await expect(win.locator('.cc-add__submit')).toBeDisabled();
  await win.locator('.cc-add__field').fill(text);
  await win.locator('.cc-add__submit').click();
  await expect(win).toHaveCount(0);
}

test('one add button: a bot address is confirmed by its name, then added', async ({ page }) => {
  await openContacts(page);
  const asked = [];
  page.on('dialog', async (d) => {
    asked.push({ type: d.type(), message: d.message() });
    await d.accept();
  });
  await pasteInWindow(page, ADDR);
  await expect.poll(() => asked.find((a) => a.type === 'confirm')?.message ?? '', { timeout: 10_000 }).toContain('Proefbot');
  await expect(page.locator('body')).toContainText('Proefbot', { timeout: 15_000 });
});

test('a no at the question adds nothing', async ({ page }) => {
  await openContacts(page);
  page.on('dialog', async (d) => { await d.dismiss(); });
  await pasteInWindow(page, ADDR);
  await page.waitForTimeout(1_500);
  await expect(page.locator('.cc-contacts')).not.toContainText('Proefbot');
});
