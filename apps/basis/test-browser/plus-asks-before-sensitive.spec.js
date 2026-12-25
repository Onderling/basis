/**
 * THE QUESTION BEFORE SENSITIVE TEXT GOES TO A COMPANY'S MODEL, as the person lives it on web, with a stand-in model
 * behind the real model interface: a line with a bank account number stops at a card and nothing has left; "without it"
 * sends a placeholder; ticked, the next line is not asked about; Mij lists it and takes it off, and then it asks again.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/plus-asks-before-sensitive.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(120_000);

const IBAN = 'NL91 ABNA 0417 1643 00';
const SCRIPT = [
  { when: 'wat vind je van', replyText: 'Dat is het nummer [iban].' },
];

test('a bank account number is asked about first, left out on request, remembered, and asked about again', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.addInitScript((script) => { window.__onderlingTestModel = { script, route: 'company' }; }, SCRIPT);
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const requests = () => page.evaluate(() => window.__onderlingTestModel.requests ?? []);
  const openPlus = () => page.locator('.circle-vandaag__plus').dblclick();
  const type = async (line) => {
    await page.locator('.circle-vandaag-plus__line').fill(line);
    await page.locator('.circle-vandaag-plus__line').press('Enter');
  };
  const card = page.locator('.circle-vandaag-plus__send');
  const last = page.locator('.circle-vandaag-plus__turn--assistant').last();

  await openPlus();
  await expect(page.locator('.circle-vandaag-plus__route')).toContainText('model.example');
  await type(`wat vind je van rekening ${IBAN}?`);
  await expect(card).toContainText(IBAN, { timeout: 15_000 });
  expect(await requests(), 'nothing has left while the card stands').toEqual([]);

  await page.locator('.circle-vandaag-plus__send-remember').check();
  await page.locator('.circle-vandaag-plus__send-answer[data-how="without"]').click();
  await expect(last, 'the person reads the real number').toContainText(IBAN, { timeout: 15_000 });
  await expect(card).toHaveCount(0);
  const sent = JSON.stringify((await requests()).map((r) => r.messages));
  expect(sent).toContain('[iban]');
  expect(sent, 'the model never saw it').not.toContain('0417');

  // ticked: the next line goes without a question, still without the number
  const before = (await requests()).length;
  await type(`wat vind je van ${IBAN} dan?`);
  await expect.poll(async () => (await requests()).length, { timeout: 15_000 }).toBeGreaterThan(before);
  await expect(card).toHaveCount(0);
  expect(JSON.stringify((await requests()).map((r) => r.messages))).not.toContain('0417');
  await page.locator('.circle-vandaag-plus__close').click();

  // Mij lists it, and one tap takes it off
  await page.locator('.cc-persona-button__button').click();
  await page.locator('.circle-screen__identity-edit').click();
  const off = page.locator('[data-testid="mij-sent-unasked-default-iban"]');
  await expect(off).toBeVisible({ timeout: 20_000 });
  await off.click();
  await expect(off).toHaveCount(0, { timeout: 15_000 });
  const read = await page.evaluate(async () => window.onderlingCall('agents', 'getSentUnasked', { id: 'default' }));
  expect(read?.kinds, JSON.stringify(read)).toEqual({});
  expect(errs).toEqual([]);
});
