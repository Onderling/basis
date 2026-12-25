/**
 * HOW THE APP LOOKS, CHANGED FROM THE "+", ON A REAL SCREEN: the page changes at once, the answer's button puts it back,
 * a colour there is not is answered with what there is, and what stands is what the next load paints.
 *
 *   PEER_TEST_PORT=5291 npx playwright test --project=no-relay test-browser/plus-appearance.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

test('the look and dark, by the command: painted at once, put back, and kept over a reload', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const html = page.locator('html');
  // the evening step would move the look by the clock: off, so what is set is what is painted
  await page.locator('.circle-vandaag__plus').dblclick();
  const say = async (line) => {
    await page.locator('.circle-vandaag-plus__line').fill(line);
    await page.locator('.circle-vandaag-plus__line').press('Enter');
  };
  const undo = page.locator('.circle-vandaag-plus__card-in');
  const keep = page.locator('.circle-vandaag-plus__card-no');

  await say('/uiterlijk avond uit');
  await keep.click();
  await expect(undo).toHaveCount(0);

  await say('/uiterlijk koel donker');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('data-look', 'cool');
  await undo.click();
  await expect(html, 'put back: the system decides again').not.toHaveAttribute('data-theme', /.*/);
  await expect(html, 'put back: the standard look').not.toHaveAttribute('data-look', /.*/);
  await expect(undo, 'nothing left to undo').toHaveCount(0);

  await say('/uiterlijk groen');
  await expect(page.locator('.circle-vandaag-plus__turn--assistant').last()).toContainText('groen');
  await expect(html).not.toHaveAttribute('data-look', /.*/);

  await say('/uiterlijk warm donker');
  await expect(html).toHaveAttribute('data-look', 'warm');
  await keep.click();
  await page.reload();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await expect(html).toHaveAttribute('data-look', 'warm');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(errs).toEqual([]);
});

// WHAT THE PERSON'S OWN MODEL PICKS, on the real page (a stand-in model behind the real model interface): the look changes at
// once with Undo; the conversation's memory is a card, and nothing changes before its yes.
test('the own model picks: the look at once, the memory of the conversation only after a yes', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.addInitScript((script) => { window.__onderlingTestModel = { script }; }, [
    { when: 'thema wat donkerder', toolCall: { id: 'setAppearance', args: { mode: 'dark' } } },
    // each answer is given once: one for the line that is cancelled, one for the line that is confirmed
    { when: 'niets meer van dit gesprek', toolCall: { id: 'assistant-memory', args: { mode: 'off' } } },
    { when: 'niets meer van dit gesprek', toolCall: { id: 'assistant-memory', args: { mode: 'off' } } },
  ]);
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__plus').dblclick();
  const say = async (line) => { await page.locator('.circle-vandaag-plus__line').fill(line); await page.locator('.circle-vandaag-plus__line').press('Enter'); };
  const card = page.locator('.circle-vandaag-plus__card');

  await say('kan het thema wat donkerder');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 15_000 });
  await card.locator('.circle-vandaag-plus__card-no').click();

  await say('ik wil dat je niets meer van dit gesprek bewaart');
  await expect(card).toContainText('Stop keeping this conversation', { timeout: 15_000 });
  await card.locator('.circle-vandaag-plus__card-no').click();
  await expect(page.locator('.circle-vandaag-plus__turn--assistant').last(), 'Cancel: said, and the conversation is still kept').toContainText('not done');

  await say('ik wil dat je niets meer van dit gesprek bewaart');
  await card.locator('.circle-vandaag-plus__card-in').click();
  await expect(page.locator('.circle-vandaag-plus'), 'it says what changed').toContainText('I no longer keep this conversation', { timeout: 15_000 });
  expect(errs, errs.join('\n')).toEqual([]);
});
