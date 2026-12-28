/**
 * EVERY DOOR THAT WRITES TO A SEALED CIRCLE'S BOARD SEALS THE WORDS.
 *
 * A circle the wizard makes is sealed. A row's `body` is what the store holds (the calls open `text` and `label` for the
 * person, never `body`), so a body that shows its words is stored in plain text.
 */
import { test, expect } from '@playwright/test';
import { bootCircle, sendCircle, circleBubbles } from './helpers.js';

test.setTimeout(180_000);

const circleOf = (page) => page.evaluate(async () => (await window.onderlingSurface?.([]))?.where?.circleId ?? null);
const stored = (page, circleId) => page.evaluate(async (cid) => {
  const r = await window.onderlingCall('pinboard', 'listOpenRequests', {});
  return (r?.items ?? []).filter((i) => i.groupId === cid || i.source?.groupId === cid).map((i) => i.body);
}, circleId);

test('the board, a typed post and the admin\'s announcement: none is stored in plain text', async ({ page }) => {
  await bootCircle(page, 'Zegel Kring');
  const circleId = await circleOf(page);
  expect((await page.evaluate((c) => window.onderlingCirclePolicy.get(c), circleId))?.storagePosture, 'the circle is sealed').toBe('p2');

  // typed in the conversation
  await sendCircle(page, '/post getypt-woord ladder', 4000);
  const answer = (await circleBubbles(page)).join(' | ');
  expect(answer, 'the answer says the person\'s own words').toContain('getypt-woord');
  expect(answer, 'the answer shows the sealed form').not.toContain('fp1:');
  await sendCircle(page, '/feed', 3500);
  const feed = (await circleBubbles(page)).at(-1);
  expect(feed, 'a typed read shows the words').toContain('getypt-woord');
  expect(feed, 'a typed read shows the sealed form').not.toContain('fp1:');
  // the "Announcement" field on the admin page
  await page.locator('.circle-view__more').click();
  await page.locator('.circle-view__more-item[data-action="admin"]').click();
  await page.locator('.cc-admin__announce-form textarea, .cc-admin textarea').first().fill('beheer-woord vergadering');
  await page.locator('.cc-admin__announce-post').click();
  await page.waitForTimeout(2500);
  await page.locator('.cc-admin__back').first().click();
  await page.waitForTimeout(1500);
  // the board's own form
  await page.locator('.circle-view__tab[data-tab="noticeboard"]').first().click();
  await page.locator('.cc-noticeboard__input, .cc-noticeboard textarea, .cc-noticeboard input[type="text"]').first().fill('bord-woord tent');
  // a proposed label is off until the person taps it: tap 'tent', so the post carries it
  const tent = page.locator('.cc-noticeboard__label', { hasText: /^tent$/ });
  await tent.click();
  await expect(tent, 'the tapped label is on').toHaveAttribute('aria-pressed', 'true');
  await page.locator('.cc-noticeboard__post,.cc-noticeboard button[data-action="post"]').first().click();
  await expect.poll(async () => (await stored(page, circleId)).length, { timeout: 20_000, message: 'three rows landed' }).toBe(3);

  const rows = await stored(page, circleId);
  const all = JSON.stringify(rows);
  for (const word of ['bord-woord', 'getypt-woord', 'beheer-woord']) expect.soft(all, `${word} is stored in plain text`).not.toContain(word);

  // the labels made from the words are sealed with them, and are back for the matcher
  const labels = await page.evaluate(async () => (await window.onderlingCall('pinboard', 'listOpenRequests', {})).items.flatMap((i) => i.requiredSkills ?? []));
  expect.soft(labels).toContain('tent');
  expect.soft(JSON.stringify(labels), 'a label is shown in its sealed form').not.toContain('fp1:');

  // and the people of the circle still read all three on the board
  const board = await page.evaluate(() => document.querySelector('.cc-noticeboard')?.innerText ?? '');
  for (const word of ['bord-woord', 'getypt-woord', 'beheer-woord']) expect.soft(board, `${word} is readable on the board`).toContain(word);
});
