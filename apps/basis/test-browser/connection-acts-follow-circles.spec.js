/**
 * THE PAIRING FORM SAYS WHAT THE DOOR DOES: a connection's acts work only in the circles ticked for it. With no circle
 * ticked a one-circle act and an act across circles are greyed, each with its reason; ticking a circle turns on the
 * one-circle acts, and only "every circle" the acts across circles. The grant holds the circles ticked, and only acts
 * left on.
 *
 *   PEER_TEST_PORT=5273 npx playwright test -c playwright.config.js --project=no-relay test-browser/connection-acts-follow-circles.spec.js
 */
import { test, expect } from '@playwright/test';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { encodePairingOffer } from '../src/v2/connectionPairing.js';
import { screenCode } from '../src/v2/screenDoor.js';
import { bootCircle } from './helpers.js';

test.setTimeout(150_000);

test('an act greys and comes back with the circles ticked, and the grant holds what was ticked', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  // one circle to tick
  await bootCircle(page, 'Thuis Kring');
  await page.locator('.circle-view__back').click();
  await page.waitForTimeout(800);
  await expect(page.locator('.cc-persona-button__button')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 60_000 });

  await page.locator('.cc-persona-button__settings').click();
  await page.locator('.cc-settings__group--devices').click();
  const form = page.locator('[data-section="connection-add"]').first();
  await expect(form).toBeVisible({ timeout: 15_000 });

  const view = await AgentIdentity.generate(new VaultMemory());
  await form.locator('.cc-mydata__connection-offer').fill(encodePairingOffer({ viewPubKey: view.pubKey, nonce: 'n-hold', label: 'scherm' }));
  await form.locator(`.cc-mydata__connection-code[data-code="${await screenCode(view.pubKey, 'n-hold')}"]`).click();

  const picker = form.locator('.cc-mydata__connection-picker');
  const act = (id) => picker.locator(`input[type=checkbox][value="${id}"]`);
  const section = (id) => picker.locator(`input[type=checkbox][value="${id}"]`);
  const oneCircle = act('calendar.listEvents');
  const across = act('tasks.listMyTasksAcrossCircles');
  await expect(oneCircle, 'the picker is shown').toBeVisible({ timeout: 10_000 });

  // no circle ticked: both greyed, each with its reason beside it
  await expect(oneCircle).toBeDisabled();
  await expect(across).toBeDisabled();
  await expect(picker.locator('.cc-mydata__connection-op-off').first()).not.toBeEmpty();

  // a circle ticked: the one-circle act comes on, the act across circles stays off
  const firstCircle = await picker.evaluate((el) => {
    const boxes = [...el.querySelectorAll('input[type=checkbox]')].map((c) => c.value);
    return boxes.find((v) => v !== '*' && v !== 'device' && !v.includes('.')) ?? null;
  });
  expect(firstCircle, 'a circle to tick').toBeTruthy();
  await section(firstCircle).check();
  await expect(oneCircle).toBeEnabled();
  await expect(across).toBeDisabled();
  await oneCircle.check();

  // every circle, on purpose: the act across circles comes on too
  await section('*').check();
  await expect(across).toBeEnabled();
  await section('*').uncheck();
  await expect(across).toBeDisabled();

  await form.locator('.cc-mydata__connection-confirm').click();
  const row = await expect.poll(async () => page.evaluate(async (vk) => {
    const r = await window.onderlingCall('household', 'listSurfaceGrants', {});
    return (r?.surfaces ?? []).find((s) => s.viewPubKey === vk) ?? null;
  }, view.pubKey), { timeout: 15_000, message: 'the grant was made' }).not.toBeNull().then(() => page.evaluate(async (vk) => {
    const r = await window.onderlingCall('household', 'listSurfaceGrants', {});
    return (r?.surfaces ?? []).find((s) => s.viewPubKey === vk) ?? null;
  }, view.pubKey));
  expect(row?.ops, 'only the act left on is granted').toEqual(['calendar.listEvents']);
  expect(errs).toEqual([]);
});
