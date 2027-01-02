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
    window.__maskMoves = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function patched(frames, timing) {
      if (this.classList?.contains('start-line__line')) window.__startMoves.push(performance.now());
      if (this.classList?.contains('start-line__mask')) window.__maskMoves.push(frames.map((f) => f.opacity));
      return animate.call(this, frames, timing);
    };
  });
  await page.goto('/');
  // the logo's line starts cut by the ring: the band is clipped to the circle inside the disc
  const mask = await page.locator('.start-line__mask').evaluate((el) => {
    const cs = getComputedStyle(el); const box = el.getBoundingClientRect(); const disc = el.parentElement.querySelector('.start-line__disc').getBoundingClientRect();
    return { overflow: cs.overflow, radius: cs.borderRadius, inset: (disc.width - box.width) / 2 };
  });
  expect(mask).toMatchObject({ overflow: 'hidden', radius: '50%', inset: 1 });
  await expect(page.locator('.circle-tabbar')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#start-line')).toHaveCount(0, { timeout: 10_000 });
  const moves = await page.evaluate(() => window.__startMoves);
  expect(moves.length, 'the line moved once (landed), not dropped by the wait').toBe(1);
  // the masked band fades with the move, on the shared track (1 in the logo, 0 once the line is out)
  const maskMoves = await page.evaluate(() => window.__maskMoves);
  expect(maskMoves).toHaveLength(1);
  expect(maskMoves[0][0]).toBe(1);
  expect(maskMoves[0].at(-1)).toBe(0);
  expect(errs).toEqual([]);
});
