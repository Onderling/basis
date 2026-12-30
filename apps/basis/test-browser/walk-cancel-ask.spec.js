/**
 * A cancelled ask leaves every member's board — two real apps over the relay.
 *
 * Anna asks the noticeboard for tents; Bram sees the ask on his board. Anna cancels it with the Cancel chip on her own
 * post. It must leave her board AND Bram's: an ask Bram can still answer after Anna withdrew it asks him for help
 * nobody wants any more.
 */
import { test, expect } from '@playwright/test';
import { bootPeers, teardown, pair, toChat, openCircleMatching } from './peerHarness.js';

test.setTimeout(300_000);

const surface = (page) => page.evaluate(() => window.onderlingSurface?.([]));
const activeCircle = async (page) => (await surface(page))?.where?.circleId ?? null;
const ASK = /tenten lenen/i;

async function openBoard(page) {
  await toChat(page);
  const tab = page.locator('.circle-view__tab[data-tab="noticeboard"]');
  if (await tab.count()) { await tab.first().click(); await page.waitForTimeout(1500); }
}
const boardText = (page) => page.evaluate(() => document.querySelector('.cc-noticeboard')?.innerText ?? '');

test('a cancelled ask leaves the asker\'s board and every other member\'s', async ({ browser }) => {
  const peers = await bootPeers(browser, 2);
  const [A, B] = peers;
  try {
    const p = await pair(A, B, { name: 'Tent Kring', re: /tent.?kring/i });
    expect(p.joined, 'the second person joined the circle').toBe(true);
    await openCircleMatching(B.page, /tent.?kring/i);
    expect(await activeCircle(B.page)).toBe(await activeCircle(A.page));

    await openBoard(A.page);
    await A.page.locator('.cc-noticeboard__input, .cc-noticeboard textarea, .cc-noticeboard input[type="text"]').first().fill('Wie kan tenten lenen?');
    await A.page.locator('.cc-noticeboard__post, .cc-noticeboard button[data-action="post"]').first().click();
    await expect.poll(async () => { await openBoard(B.page); return boardText(B.page); },
      { timeout: 60_000, message: "Anna's ask reaches Bram's board" }).toMatch(ASK);

    // Anna cancels it on her own post
    await openBoard(A.page);
    const cancel = A.page.locator('.cc-noticeboard__chip[data-action="cancel"]').first();
    await expect(cancel, 'Anna has a Cancel on her own ask').toBeVisible({ timeout: 15_000 });
    A.page.on('dialog', (d) => d.accept());
    await cancel.click();
    await expect.poll(async () => { await openBoard(A.page); return boardText(A.page); },
      { timeout: 30_000, message: "the cancelled ask leaves Anna's board" }).not.toMatch(ASK);

    // …and Bram's board: no card for it, so no "Help mee" on an ask nobody wants any more
    await expect.poll(async () => { await openBoard(B.page); return boardText(B.page); },
      { timeout: 60_000, message: "the cancelled ask is still on Bram's board, with Help mee" }).not.toMatch(ASK);
  } finally { await teardown(peers); }
});
