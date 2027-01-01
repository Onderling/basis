/**
 * THE START ON A REAL PAGE: the logo cover is in the page from its first paint, and its line lands on the tab bar (the
 * move plays, not the wait's floor) once the bar is painted AND the first circle read is done: the shared gate
 * (createStartLanding, src/v2/startLine.js) the phone lands through too. Then the cover is gone and the bar is there.
 *
 *   npx playwright test --project=no-relay test-browser/start-line-lands.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(60_000);

test('the start\'s line lands on the bar after the first read, then the cover goes', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  // note each move the cover plays, and when (before any module runs)
  await page.addInitScript(() => {
    window.__startMoves = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function patched(frames, timing) {
      if (this.classList?.contains('start-line__line')) window.__startMoves.push(performance.now());
      return animate.call(this, frames, timing);
    };
  });
  await page.goto('/');
  await expect(page.locator('.circle-tabbar')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#start-line')).toHaveCount(0, { timeout: 10_000 });
  const moves = await page.evaluate(() => window.__startMoves);
  expect(moves.length, 'the line moved once (landed), not dropped by the wait').toBe(1);
  expect(errs).toEqual([]);
});
