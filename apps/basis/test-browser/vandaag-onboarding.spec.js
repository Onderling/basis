/**
 * VANDAAG'S ONBOARDING STRIP: the set-up cards (key, connection point, name, "Nieuw bij Basis?") folded into ONE
 * closed strip whose line counts what is left; a tap opens it. Each card goes once done, never a modal and never in
 * the way. No "begin" card: a person in no circle reads one line that points to Circles.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/vandaag-onboarding.spec.js
 */
import { test, expect } from '@playwright/test';
import { openOnboardingStrip } from './helpers.js';

test.setTimeout(90_000);

test('the strip: closed, it counts what is left; open, each card goes once done; no circle: one line', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const strip = page.locator('.circle-screen__onb-strip');
  const card = (id) => page.locator(`.circle-screen__onb-card[data-card="${id}"]`);
  await expect(strip, 'a fresh device: the strip, closed').toHaveText(/(things left to set up|dingen om in te stellen)/, { timeout: 20_000 });
  await expect(card('handle'), 'closed: the cards do not show').toBeHidden();
  await expect(card('begin'), 'no begin card: both doors are on Circles').toHaveCount(0);
  await expect(page.locator('.circle-screen__onb-nocircle'), 'in no circle: the one line').toBeVisible();

  await openOnboardingStrip(page);
  await expect(card('handle'), 'open: the handle card').toBeVisible();
  await expect(card('intro')).toBeVisible();
  await card('handle').locator('.circle-screen__onb-handle').fill('anna');
  await card('handle').locator('button[type="submit"]').click();
  await expect(card('handle'), 'a handle set: the card goes').toHaveCount(0, { timeout: 20_000 });

  await card('intro').locator('.circle-screen__onb-btn--ghost').click();   // "Begrepen": the card's text link
  await expect(card('intro'), 'seen: the card goes').toHaveCount(0, { timeout: 20_000 });

  // the strip is never a modal: the rest of Vandaag is there
  await expect(page.locator('.circle-vandaag__plus')).toBeVisible();
  expect(errs).toEqual([]);
});

test('the key card: the words never show by themselves — "Toon" opens them, typing every word back ends the card and the root', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const key = page.locator('.circle-screen__onb-card[data-card="key"]');
  await openOnboardingStrip(page);
  await expect(key, 'a fresh device: the key card').toBeVisible({ timeout: 20_000 });
  // nothing on screen holds the phrase until the explicit step
  await expect(page.locator('.cc-mydata-mnemonic__words')).toHaveCount(0);
  await key.locator('.circle-screen__onb-btn').first().click();
  const words = page.locator('.cc-mydata-mnemonic__words');
  await expect(words, '"Toon" opens the words').toBeVisible({ timeout: 20_000 });
  const phrase = (await words.textContent()).trim();
  expect(phrase.split(/\s+/).length).toBe(24);
  await page.locator('[data-testid="mnemonic-written"]').click();
  await expect(words).toHaveCount(0);
  // one word off: said, and nothing changes
  const off = phrase.split(/\s+/); off[3] = off[3] === 'abandon' ? 'ability' : 'abandon';
  const field = page.locator('[data-testid="mnemonic-typeback"]');
  await field.fill(off.join(' '));
  await page.locator('[data-testid="mnemonic-typeback-confirm"]').click();
  await expect(page.locator('.cc-mydata-mnemonic__said'), 'a wrong word is said').not.toBeEmpty({ timeout: 20_000 });
  await expect(field, 'the field is cleared').toHaveValue('');
  // every word right: done, and the card goes
  await field.fill(phrase);
  // the confirm always asks for a restart, so the root leaves this browser's memory (restartRequired.js): the stop
  // screen, and its one button starts the page again
  await page.locator('[data-testid="mnemonic-typeback-confirm"]').click();
  await expect(page.locator('#cc-restart-stop'), 'the restart is asked').toBeVisible({ timeout: 30_000 });
  const restarted = page.waitForEvent('load', { timeout: 60_000 });
  await page.locator('#cc-restart-stop button').click();
  await restarted;
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 30_000 });
  await expect(key, 'typed back: the card goes, and stays gone').toHaveCount(0);
  // the browser no longer keeps the words: the op says so after the start
  await page.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 60_000 });
  const again = await page.evaluate(() => window.onderlingCall('household', 'revealOwnerPhrase', {}));
  expect(again?.error, JSON.stringify(again)).toBe('phrase-not-stored');
  // …and Check my words says yes to the words on paper, from Settings → Herstel
  await page.locator('.cc-persona-button__settings').click();
  await page.locator('.cc-settings__group--recovery').click();
  await page.locator('.cc-mydata__mnemonic-check').click();
  await page.locator('[data-testid="mnemonic-check"]').fill(phrase);
  await page.locator('[data-testid="mnemonic-check-submit"]').click();
  await expect(page.locator('.cc-mydata-mnemonic__said'), 'the words are right').toHaveText(/^(Dit zijn jouw woorden\.|These are your words\.)$/, { timeout: 20_000 });
  expect(errs).toEqual([]);
});

test('the key card: "Later" puts it away', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const key = page.locator('.circle-screen__onb-card[data-card="key"]');
  await openOnboardingStrip(page);
  await expect(key).toBeVisible({ timeout: 20_000 });
  await key.locator('.circle-screen__onb-btn--quiet').click();
  await expect(key, 'later: the card goes for now').toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('.cc-mydata-mnemonic__words'), 'and no words were shown').toHaveCount(0);
});

test('a device restored with the words: the retire card stands open above the closed line, and there is no key card', async ({ page, browser }) => {
  const first = await browser.newContext({ storageState: await page.context().storageState() });
  const there = await first.newPage();
  await there.goto('/');
  const call = (p, op, args) => p.evaluate(([o, a]) => window.onderlingCall('household', o, a), [op, args]);
  const ready = (p) => p.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 20_000 });
  await ready(there);
  let mnemonic = null;
  await expect.poll(async () => { mnemonic = (await call(there, 'revealOwnerPhrase', {}).catch(() => null))?.mnemonic ?? null; return !!mnemonic; }, { timeout: 20_000 }).toBe(true);
  await first.close();

  await page.goto('/');
  const key = page.locator('.circle-screen__onb-card[data-card="key"]');
  await openOnboardingStrip(page);
  await expect(key, 'before the restore this device holds words of its own').toBeVisible({ timeout: 20_000 });
  expect((await call(page, 'restoreOwnerPhrase', { mnemonic }))?.ok).toBe(true);
  await page.reload();
  await page.locator('.cc-overlay-card button').filter({ hasText: /^(not now|niet nu)$/i }).click();   // "Finishing your restore"
  const strip = page.locator('.circle-screen__onb-strip');
  const retire = page.locator('.circle-screen__onb-card[data-card="retire"]');
  await expect(strip).toHaveAttribute('aria-expanded', 'false');
  await expect(retire, 'the old device still counts: said at once, the line still closed').toBeVisible();
  expect((await retire.boundingBox()).y).toBeLessThan((await strip.boundingBox()).y);
  await openOnboardingStrip(page);
  await expect(page.locator('.circle-screen__onb-card[data-card="intro"]'), 'the other cards are there').toBeVisible({ timeout: 20_000 });
  await ready(page);
  await expect.poll(async () => (await call(page, 'revealOwnerPhrase', {}).catch(() => null))?.error ?? null, { timeout: 20_000 }).toBe('phrase-not-stored');
  await expect(key, 'restored: no key card').toHaveCount(0);
});
