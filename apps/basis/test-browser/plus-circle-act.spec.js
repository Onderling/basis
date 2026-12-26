/**
 * THE "+" ACTS IN A CIRCLE WHERE THE CIRCLE IS CLEAR. One circle holds a Boodschappen list; "zet melk op de
 * boodschappen" typed in the "+" goes on that list at once, as the person, and the sheet says what it did. The circle's
 * own ops read it back: the line is there.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/plus-circle-act.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootCircle } from './helpers.js';

test.setTimeout(180_000);

const NAME = 'Plus Kring';

test('"zet melk op de boodschappen" in the "+" lands on the one circle that has that list', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, NAME);
  await page.locator('.circle-view__back').click();
  await page.waitForTimeout(800);
  const tile = page.locator('.circle-tile', { hasText: NAME }).first();
  const circleId = await tile.getAttribute('data-circle-id');
  expect(circleId, 'the circle exists').toBeTruthy();

  // the circle's lists on (the admin's setting), and its shopping list, through the lists' own ops
  await tile.click();
  await page.waitForTimeout(1500);
  await page.locator('.circle-view__more').click();
  await page.locator('.circle-view__more-item[data-action="settings"]').click();
  const box = page.locator('input[data-feature="lists"]');
  await expect(box).toBeVisible({ timeout: 10_000 });
  if (!(await box.isChecked())) await box.check();
  await page.locator('.circle-settings__save').click();
  await page.waitForTimeout(800);
  const made = await page.evaluate((cid) => window.onderlingCall('lists', 'createList', { circleId: cid, text: 'Boodschappen' }), circleId);
  expect(made?.ok, JSON.stringify(made)).not.toBe(false);
  for (const sel of ['.circle-settings__back', '.circle-view__back']) {
    const b = page.locator(sel);
    if (await b.count()) { await b.first().click(); await page.waitForTimeout(800); }
  }

  // the "+" line, on Vandaag
  await page.locator('[data-tab="screens"]').first().click();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__plus').dblclick();
  await page.locator('.circle-vandaag-plus__line').fill('zet melk op de boodschappen');
  await page.locator('.circle-vandaag-plus__line').press('Enter');
  await expect(page.locator('.circle-vandaag-plus__card'), 'one circle holds the list: no card, it runs').toHaveCount(0);
  await expect(page.locator('.circle-vandaag-plus__turn--assistant').last(), 'the thread says what it did').toBeVisible({ timeout: 15_000 });

  // the circle's own read: melk is on its Boodschappen
  const entries = await page.evaluate((cid) => window.onderlingCall('lists', 'listEntries', { circleId: cid, list: 'Boodschappen' }), circleId);
  expect((entries?.items ?? []).map((e) => e.label), JSON.stringify(entries)).toContain('melk');
  expect(errs, errs.join('\n')).toEqual([]);
});

// AN ASK TO THE CIRCLE reaches every member: the "+" offers it as a card naming the ask, nothing is posted before the
// yes, and the yes posts it on the circle's board with only the ask as its text (ledger L1786).
test('"vraag aan de kring of iemand zaterdag kan" in the "+" is a card, and its yes posts the ask', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, 'Vraag Kring');
  await page.locator('.circle-view__back').click();
  await page.waitForTimeout(800);
  const circleId = await page.locator('.circle-tile', { hasText: 'Vraag Kring' }).first().getAttribute('data-circle-id');
  expect(circleId, 'the circle exists').toBeTruthy();
  const open = async () => ((await page.evaluate((cid) => window.onderlingCall('pinboard', 'listOpenRequests', { circleId: cid }), circleId))?.items ?? [])
    .map((p) => p?.text ?? p?.title ?? p?.body ?? '');

  await page.locator('[data-tab="screens"]').first().click();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__plus').dblclick();
  await page.locator('.circle-vandaag-plus__line').fill('vraag aan de kring of iemand zaterdag kan');
  await page.locator('.circle-vandaag-plus__line').press('Enter');
  const card = page.locator('.circle-vandaag-plus__card');
  await expect(card, 'an ask to everyone waits for a yes').toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('iemand zaterdag kan');
  expect(await open(), 'nothing is posted before the yes').not.toContain('iemand zaterdag kan');

  await card.locator(`.circle-vandaag-plus__card-in[data-circle-id="${circleId}"]`).click();
  await expect.poll(open, { timeout: 15_000, message: 'the yes posts the ask, its words only' }).toContain('iemand zaterdag kan');
  expect(errs, errs.join('\n')).toEqual([]);
});

// A CHORE FOR THE CIRCLE lands on the others' screens: even in the one circle that reads the line, the "+" shows it as
// a card naming the line, nothing is made before the yes, and the yes makes the chore there (Frits 2026-12-23). A
// list item stays at once (the first test above).
test('"nieuwe taak gras maaien" in the "+" is a card, and its yes makes the chore in the circle', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, 'Taak Kring');
  await page.locator('.circle-view__back').click();
  await page.waitForTimeout(800);
  const circleId = await page.locator('.circle-tile', { hasText: 'Taak Kring' }).first().getAttribute('data-circle-id');
  expect(circleId, 'the circle exists').toBeTruthy();
  const chores = async () => JSON.stringify(await page.evaluate((cid) => window.onderlingCall('tasks', 'listOpen', { circleId: cid }), circleId));

  await page.locator('[data-tab="screens"]').first().click();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__plus').dblclick();
  await page.locator('.circle-vandaag-plus__line').fill('nieuwe taak gras maaien');
  await page.locator('.circle-vandaag-plus__line').press('Enter');
  const card = page.locator('.circle-vandaag-plus__card');
  await expect(card, 'a chore for everyone waits for a yes').toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('gras maaien');
  await expect(card, 'it says what the line becomes').toContainText('a chore for the circle');
  expect(await chores(), 'nothing is made before the yes').not.toContain('gras maaien');

  await card.locator(`.circle-vandaag-plus__card-in[data-circle-id="${circleId}"]`).click();
  await expect.poll(chores, { timeout: 15_000, message: 'the yes makes the chore in the circle' }).toContain('gras maaien');
  expect(errs, errs.join('\n')).toEqual([]);
});

// A MESSAGE TO THE CIRCLE from the "+" reaches everyone: a card naming the message, nothing said before the yes, and the
// yes says it in the circle's conversation as the person, the way a typed line goes (Frits 2026-12-23).
test('"stuur een bericht naar de kring: ik ben later" in the "+" is a card, and its yes says it in the circle', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, 'Bericht Kring');
  await page.locator('.circle-view__back').click();
  await page.waitForTimeout(800);
  const circleId = await page.locator('.circle-tile', { hasText: 'Bericht Kring' }).first().getAttribute('data-circle-id');
  expect(circleId, 'the circle exists').toBeTruthy();

  await page.locator('[data-tab="screens"]').first().click();
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await page.locator('.circle-vandaag__plus').dblclick();
  await page.locator('.circle-vandaag-plus__line').fill('stuur een bericht naar de kring: ik ben vandaag later');
  await page.locator('.circle-vandaag-plus__line').press('Enter');
  const card = page.locator('.circle-vandaag-plus__card');
  await expect(card, 'a message to everyone waits for a yes').toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('ik ben vandaag later');
  await card.locator(`.circle-vandaag-plus__card-in[data-circle-id="${circleId}"]`).click();
  await expect(page.locator('.circle-vandaag-plus__turn--assistant').last(), 'the thread says where it went').toContainText('Bericht Kring', { timeout: 15_000 });

  // the circle's conversation holds the line, as the person's own
  await page.locator('.circle-vandaag-plus__close').first().click();
  await page.locator('[data-tab="circles"]').click();
  await page.locator('.circle-tile', { hasText: 'Bericht Kring' }).first().click();
  await expect(page.locator('.circle-view').getByText('ik ben vandaag later'), 'the line is in the circle').toBeVisible({ timeout: 15_000 });
  expect(errs, errs.join('\n')).toEqual([]);
});

// A MESSAGE TO A PERSON from the "+": the card names them on its button, Cancel sends nothing, and the yes puts the line in
// that person's thread (no connection here: it waits there, and the "+" says so or says it went, never that it failed).
test('"/stuur Cor: ik ben later" in the "+" is a card, its yes puts the line in Cor\'s thread, and ticked, the next one goes at once', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const cor = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString('base64url');
  const added = await page.evaluate((webid) => window.onderlingCall('pinboard', 'addContact', { webid, pubKey: webid, displayName: 'Cor' }), cor);
  expect(added?.error ?? null, JSON.stringify(added)).toBeNull();

  await page.locator('.circle-vandaag__plus').dblclick();
  const say = async (line) => { await page.locator('.circle-vandaag-plus__line').fill(line); await page.locator('.circle-vandaag-plus__line').press('Enter'); };
  const card = page.locator('.circle-vandaag-plus__card');
  await say('/stuur Cor: niet versturen');
  await expect(card).toContainText('niet versturen', { timeout: 15_000 });
  await card.locator('.circle-vandaag-plus__card-no').click();
  await expect(card).toHaveCount(0);

  await say('/stuur Cor: ik ben later');
  await expect(card).toContainText('ik ben later', { timeout: 15_000 });
  await expect(card.locator('.circle-vandaag-plus__card-in')).toContainText('Cor');
  await card.locator('.circle-vandaag-plus__card-remember').check();   // next time without asking
  await card.locator('.circle-vandaag-plus__card-in').click();
  await expect(page.locator('.circle-vandaag-plus__turn--assistant').last(), 'it says who it is for').toContainText('Cor', { timeout: 20_000 });
  // the next typed line for Cor goes at once: no card, and the answer says to whom
  const turns = page.locator('.circle-vandaag-plus__turn--assistant');
  const before = await turns.count();
  await say('/stuur Cor: neem brood mee');
  await expect.poll(() => turns.count(), { timeout: 20_000 }).toBeGreaterThan(before);
  await expect(turns.last()).toContainText('Cor');
  await expect(card).toHaveCount(0);

  await page.locator('.circle-vandaag-plus__close').first().click();
  // Cor writes back: under the line it answers, as a quote with where it comes from, and a button to the thread
  await page.evaluate((id) => window.onderlingContactChannel.persistInbound({ contactId: id, fromAddr: id, text: 'is goed, tot straks' }), cor);
  await page.locator('.circle-vandaag__plus').dblclick();
  const quote = page.locator('.circle-vandaag-plus__reply').first();
  await expect(quote).toContainText('is goed, tot straks', { timeout: 15_000 });
  await expect(quote).toContainText('Cor');
  await quote.locator('.circle-vandaag-plus__reply-open').click();
  await expect(page.locator('.circle-vandaag-plus__line'), 'the sheet is closed').toHaveCount(0);
  await expect(page.getByText('is goed, tot straks').first(), 'and that thread is open').toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('ik ben later').first(), 'the line is in the thread').toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('neem brood mee').first(), 'and the one that went without asking').toBeVisible();
  await expect(page.getByText('niet versturen')).toHaveCount(0);
  expect(errs, errs.join('\n')).toEqual([]);
});
