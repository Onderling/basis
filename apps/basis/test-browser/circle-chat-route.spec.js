/**
 * A CIRCLE'S CHAT AND THE ROUTE ITS MODEL ANSWERS BY, on web, with a stand-in model behind the real model interface: a
 * company's model gets the person's line and not what the circle holds, the bubble says so, and one tap sends it for that
 * one question; a model on this machine gets it at once and nothing is offered.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/circle-chat-route.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootCircle, sendCircle } from './helpers.js';

test.setTimeout(120_000);

const SCRIPT = [{ when: 'hoe staat het met de melkproef', replyText: 'Dat weet ik niet.' }];
/** How a looked-up task stands in what the model reads (never typed by the person). */
const LOOKED_UP = 'task: melkproef';

async function circleWithModel(page, route) {
  await page.addInitScript(([script, r]) => { window.__onderlingTestModel = { script, ...(r ? { route: r } : {}) }; }, [SCRIPT, route]);
  await bootCircle(page, 'Route Kring', { tasks: true });
  // the circle allows a model (a new circle forbids one; the alpha settings do not show the switch)
  await page.evaluate(async () => {
    const at = 'basis.circlePolicy.';
    const ids = Object.keys(localStorage).filter((k) => k.startsWith(at)).map((k) => k.slice(at.length));
    for (const id of ids) await window.onderlingCirclePolicy.update(id, { llmTool: 'user' });
  });
  await sendCircle(page, '@assistant add melkproef');
}
const requests = (page) => page.evaluate(() => (window.__onderlingTestModel.requests ?? []).map((r) => JSON.stringify(r.messages)));
const offer = (page) => page.locator('.circle-view__bubble button', { hasText: /Send it for this one question|Stuur het mee voor deze ene vraag/ });

test('a company\'s model does not get the circle\'s words, unless the person sends them for one question', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await circleWithModel(page, 'company');
  await sendCircle(page, '@assistant hoe staat het met de melkproef');
  await expect(offer(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.circle-view__bubble').last()).toContainText('model.example');
  const first = await requests(page);
  expect(first).toHaveLength(1);
  expect(first[0]).toContain('hoe staat het met de melkproef');
  expect(first[0]).not.toContain(LOOKED_UP);

  await offer(page).click();
  await expect.poll(async () => (await requests(page)).length, { timeout: 15_000 }).toBe(2);
  expect((await requests(page))[1]).toContain(LOOKED_UP);

  // only that once
  await sendCircle(page, '@assistant hoe staat het met de melkproef nu');
  await expect.poll(async () => (await requests(page)).length, { timeout: 15_000 }).toBe(3);
  expect((await requests(page))[2]).not.toContain(LOOKED_UP);
  expect(errs).toEqual([]);
});

test('a model on this machine gets them at once, and nothing is offered', async ({ page }) => {
  await circleWithModel(page, null);
  await sendCircle(page, '@assistant hoe staat het met de melkproef');
  await expect(page.locator('.circle-view__bubble').last()).toContainText('Dat weet ik niet.', { timeout: 15_000 });
  const sent = await requests(page);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain(LOOKED_UP);
  await expect(offer(page)).toHaveCount(0);
});
