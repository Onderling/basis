/**
 * "ADD TASK" ON THE TASKS TAB OPENS A FORM IN A PERSON'S WORDS. A walk on the phone found it opening the raw op form:
 * title "tasks:addTask", every param by its programme name ("dueAt", "claimConfirmation"), the model's hint as intro.
 * The form is the "+ → Task" entry's: its own title, the fields it declares with their labels, and the task it makes
 * lands in the circle.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/tasks-tab-add-form.spec.js
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { bootCircle } from './helpers.js';

const words = (key) => ['en', 'nl'].map((l) => key.split('.').slice(1)
  .reduce((o, s) => o?.[s], JSON.parse(readFileSync(new URL(`../src/locales/circle.${l}.json`, import.meta.url), 'utf8')))?.text);

test('the Tasks tab add: the entry\'s form, labelled, and the task it makes is in the circle', async ({ page }) => {
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, 'Taak Kring');
  await page.locator('.circle-view__tab[data-tab="tasks"]').click();
  await page.locator('.circle-view__taken-add').click();

  const panel = page.locator('.cc-page-header').last();
  await expect(panel).toBeVisible({ timeout: 10_000 });
  const title = (await page.locator('.cc-page-title').last().textContent())?.trim();
  expect(words('circle.attach.task'), `title "${title}"`).toContain(title);

  const labels = await page.locator('.cc-page-form .cc-field-label').allTextContents();
  const text = labels.join(' | ');
  expect(text, 'no programme names').not.toMatch(/addTask|dueAt|claimConfirmation|claimLease|definitionOfDone/);
  expect(words('circle.attach.task_text').some((w) => text.includes(w)), text).toBe(true);
  expect(await page.locator('.cc-page-hint').count(), 'no model hint as intro').toBe(0);

  await page.locator('.cc-page-form input[name="text"], .cc-page-form textarea[name="text"]').first().fill('ramen lappen');
  await page.locator('.cc-page-form .cc-form-submit').click();
  // the form made the task in THIS circle (read through the waist; that the open tab paints it is a test of its own)
  const circleId = await page.evaluate(async () => {
    const r = await window.onderlingCall('pinboard', 'listMyCircles', {});
    return (r?.circles ?? []).map((c) => (typeof c === 'string' ? c : c?.id)).find((id) => r?.names?.[id] === 'Taak Kring') ?? null;
  });
  expect(circleId, 'the circle made above is listed').toBeTruthy();
  await expect.poll(async () => JSON.stringify(await page.evaluate(
    async (cid) => window.onderlingCall('tasks', 'listOpen', { circleId: cid }).catch((e) => ({ error: String(e) })), circleId)),
  { timeout: 15_000, message: 'the task is in the circle' }).toContain('ramen lappen');
  // and the open tab shows it, without being left and opened again (the walk: "No tasks in this circle yet." stayed)
  await expect(page.locator('.circle-view__task-text', { hasText: 'ramen lappen' }), 'the open tab shows the new task').toBeVisible({ timeout: 10_000 });
  expect(errs).toEqual([]);
});
