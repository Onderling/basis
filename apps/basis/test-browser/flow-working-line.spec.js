/**
 * A FLOW SCREEN SAYS IT IS WORKING WHILE A RUN GOES, and never paints an end before the answer.
 *
 * The phone walk (Finish retiring after a restore): during the 6 s retire the modal read "That did not work." with Try
 * again, then turned into Done by itself: the flow runner had moved the instance the screen held to 'running', and a
 * repaint mid-run painted that as an ended flow with no outcome. The runner now runs on a copy (its own test), and both
 * flow painters paint the act strip's "Working…" until the answer comes. This walks the web's door to the retire
 * (Settings, Devices, Retire my other devices) and records every line the card showed between the submit and the answer.
 */
import { test, expect } from '@playwright/test';

test('Retire my other devices: Working… shows after the submit, then the answer; nothing ends before it', async ({ page }) => {
  test.setTimeout(120_000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.cc-persona-button__button')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 60_000 });

  await page.locator('.cc-persona-button__settings').click();
  await page.locator('.cc-settings__group--devices').click();
  const replace = page.locator('.cc-mydata__replace').first();
  await expect(replace, 'the devices group offers the retire').toBeVisible({ timeout: 15_000 });
  await replace.click();

  const phrase = page.locator('textarea').last();
  await expect(phrase, 'the ceremony asks for the phrase').toBeVisible({ timeout: 10_000 });
  // a valid phrase that is not this owner's: the retire runs through the flow and ends on its own words
  await phrase.fill('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');

  // every paragraph the card shows from here on, in order (a paint replaces the card's children)
  await page.evaluate(() => {
    window.__flowLines = [];
    const seen = (n) => { if (n?.nodeType === 1 && n.tagName === 'P') window.__flowLines.push({ working: n.dataset.flowWorking === '1', text: n.textContent }); };
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) seen(n); }).observe(document.body, { childList: true, subtree: true });
  });
  const submit = phrase.locator('xpath=..').locator('button.cc-btn--primary').first();
  await submit.click();

  await expect.poll(() => page.evaluate(() => window.__flowLines.some((l) => !l.working)), { timeout: 30_000 }).toBe(true);
  const lines = await page.evaluate(() => window.__flowLines);
  const firstEnd = lines.findIndex((l) => !l.working);
  expect(lines.slice(0, firstEnd).some((l) => l.working), `Working… painted before the answer: ${JSON.stringify(lines)}`).toBe(true);
  expect(lines[firstEnd].text, 'the answer is the phrase refusal, not a bare failure').not.toBe('That did not work.');
  expect(errs, 'no page errors').toEqual([]);
});
