/**
 * THE PERSONA BUTTON AND THE OPEN ME PANEL SAY "CONNECTED" WHEN THE RELAY COMES UP, WITHOUT A TAB CHANGE. After a cold
 * start the first read comes before the relay socket opens; the button said "not connected" until the person moved to
 * another tab (the phone walk of 2026-12-29), and an open Me panel's row waited for its next paint. Both now hear the
 * agent's relay change and repaint.
 *
 * The relay is HELD at first (every socket to it is closed), so the first read is "not connected" for certain; then it
 * is let through. Without the wiring the button and the row stay "not connected": the walk fails, as a walk of the
 * wiring must (the first version passed with the wiring off, because the socket opened before the first paint).
 *
 *   PEER_TEST_PORT=5291 PEER_TEST_RELAY=ws://127.0.0.1:8813 npx playwright test test-browser/walk-persona-connected.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(150_000);

test('the persona button and the open Me panel turn connected once the relay answers, with no tab change', async ({ page }) => {
  const relayPort = ((process.env.PEER_TEST_RELAY || '').match(/:(\d+)/) ?? [])[1] ?? null;
  test.skip(!relayPort, 'needs the relay fixture (PEER_TEST_RELAY)');
  let held = true;
  await page.routeWebSocket(new RegExp(`:${relayPort}(/|$)`), (ws) => { if (held) ws.close(); else ws.connectToServer(); });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const button = page.locator('.cc-persona-button__button');
  await expect(button).toBeVisible();
  await expect(button, 'held: the relay is not up yet').toHaveAttribute('aria-label', /not connected/, { timeout: 30_000 });
  // the Me panel open while the relay is down: its availability row says so
  await button.click();
  const row = page.locator('.cc-persona-panel [data-row="availability"]');
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row, 'the panel row: not connected').toContainText(/not connected/i);
  held = false;   // the relay transport dials again on its own
  await expect(button, 'the button says connected without a tab change').toHaveAttribute('aria-label', /available, connected/, { timeout: 90_000 });
  await expect(row, 'the open panel\'s row follows, without being opened again').not.toContainText(/not connected/i, { timeout: 10_000 });
  await expect(row).toContainText(/connected/i);
  expect(errs).toEqual([]);
});
