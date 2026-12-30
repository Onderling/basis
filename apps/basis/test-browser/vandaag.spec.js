/**
 * VANDAAG, ON A REAL SCREEN (2026-10-15). The app opens on Vandaag — the home: the person's own first page, seeded
 * once (the coming week, my tasks, the circles with news). "Pas aan" changes it through the screen ops, and the
 * change survives a reload.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/vandaag.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

// the stored page's blocks: not Vandaag's declared top ("Wacht op jou", "Nieuw voor jou"), which a person does not place
// or move
const TOP = ['awaiting', 'forYou'];
const pageBlocks = (page, field) => page.locator('.circle-screen__block')
  .evaluateAll((els, [f, top]) => els.filter((e) => !top.includes(e.dataset.blockType)).map((e) => e.dataset[f]), [field, TOP]);
const blockTypes = (page) => pageBlocks(page, 'blockType');
const blockIds = (page) => pageBlocks(page, 'blockId');

test('opens on Vandaag; a block moved in "Pas aan" stays moved after a reload', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head'), 'the app opens on Vandaag').toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-tab="screens"]').first()).toBeVisible();
  // the seeded page: the first steps (the onboarding strip), the coming week and my tasks (both painted as the
  // cross-circle items block), the circles with news
  await expect.poll(() => blockTypes(page), { timeout: 20_000 }).toEqual(['onboarding', 'items', 'items', 'circlesUnread']);
  const [a, b, c, d] = await blockIds(page);

  // "Pas aan": move the first block down — a screen op (kept, logged, undoable)
  await page.locator('.circle-vandaag__customise').click();
  await page.locator('.vandaag-customise [data-act="down"]').first().click();
  await page.locator('.cc-window__close').click();
  await expect.poll(() => blockIds(page), { timeout: 20_000 }).toEqual([b, a, c, d]);
  await page.reload();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => blockIds(page), { timeout: 20_000 }).toEqual([b, a, c, d]);
  // …and "Ongedaan maken" puts it back
  await page.locator('.circle-vandaag__customise').click();
  await page.locator('.cc-window__foot [data-act="undo"]').click();
  await page.locator('.cc-window__close').click();
  await expect.poll(() => blockIds(page), { timeout: 20_000 }).toEqual([a, b, c, d]);
  expect(errs).toEqual([]);
});

test('"meer" opens one block whole, and back returns to the page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const when = await page.evaluate(() => { const d = new Date(Date.now() + 86_400_000); d.setHours(10, 0, 0, 0); return d.toISOString(); });
  const made = await page.evaluate(async (w) => window.onderlingCall('calendar', 'addEvent', { title: 'kapper', when: w }), when);
  expect(made?.ok, JSON.stringify(made)).toBe(true);
  await page.locator('[data-tab="circles"]').first().click();
  await page.locator('[data-tab="screens"]').first().click();
  const more = page.locator('.circle-screen__more').first();
  await expect(more).toBeVisible({ timeout: 20_000 });
  await more.click();
  await expect(page.locator('.circle-vandaag__back')).toBeVisible();
  await expect.poll(() => blockIds(page), { timeout: 10_000 }).toHaveLength(1);
  await page.locator('.circle-vandaag__back').click();
  await expect.poll(() => blockTypes(page), { timeout: 20_000 }).toHaveLength(4);
});

test('a notes block added in "Pas aan" takes a labels filter, kept after a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__customise').click();
  await page.locator('.vandaag-customise__line[data-type="notes"] [data-act="add"]').click();
  const labels = page.locator('.vandaag-customise input[data-control="labels"]');
  await expect(labels).toBeVisible({ timeout: 10_000 });
  await labels.fill('Werk, thuis');
  await labels.blur();
  await expect(page.locator('.vandaag-customise input[data-control="labels"]')).toHaveValue('werk, thuis', { timeout: 10_000 });
  await page.locator('.cc-window__close').click();
  await page.reload();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__customise').click();
  // every block starts closed: the notes block (the last one) opens to show its labels
  await page.locator('.vandaag-customise .vandaag-customise__line[data-block-id] [data-act="open"]').last().click();
  await expect(page.locator('.vandaag-customise input[data-control="labels"]')).toHaveValue('werk, thuis');
});
