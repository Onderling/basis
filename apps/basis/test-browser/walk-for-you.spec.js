/**
 * "Nieuw voor jou" on Today, two real apps over the relay. A makes a circle and goes back to Today; B joins it (A admitted
 * B: a row). A opens the circle: the circle in front reads its own rows, so the joined row is gone. B writes in the
 * circle: a circle line is conversation, not addressed to A, so it lands in "Kringen met nieuws", never in "Nieuw voor
 * jou" (one rule, `isAddressedToMe`). B writes to A directly, twice (two rows). A sets one aside with ✕ (it stays gone
 * after a reload, the other stays), then "Alles gelezen" empties the block, and the block is gone (never an empty block).
 *
 *   PEER_TEST_PORT=5273 PEER_TEST_RELAY=ws://127.0.0.1:8797 npx playwright test --project=relay test-browser/walk-for-you.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootPeers, teardown, gotoCircles, createCircle, openCircleMatching, toChat, getInvite, joinFromInvite, sendChat, sendDirectMessage } from './peerHarness.js';

test.setTimeout(300_000);
const RE = /voor.?jou.?kring/i;

// "Kringen met nieuws": the circles with something unread, as their row text
async function circlesWithNews(page) {
  return page.locator('.circle-screen__block[data-block-type="circlesUnread"] .circle-screen__circles-unread-row')
    .evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
}

async function forYou(page) {
  if (!(await page.locator('[data-tab="screens"]').count())) await gotoCircles(page);
  await page.locator('[data-tab="screens"]').first().click();
  await page.waitForTimeout(1200);
  return page.locator('.circle-screen__block[data-block-type="forYou"] .circle-screen__for-you-row')
    .evaluateAll((els) => els.map((e) => `${e.dataset.kind}|${e.textContent.replace(/\s+/g, ' ').trim()}`));
}

test('what came in for me is on Today; set aside, it stays gone; all read, the block is gone', async ({ browser }) => {
  const peers = await bootPeers(browser, 2);
  const [A, B] = peers;
  try {
    // A makes the circle and takes its invite, then is on Today (not in the circle) when B joins
    await gotoCircles(A.page);
    await createCircle(A.page, 'Voor Jou Kring');
    await openCircleMatching(A.page, RE);
    await toChat(A.page);
    const invite = await getInvite(A.page, 'for-you-invite');
    expect(invite, 'A has an invite').toBeTruthy();
    await gotoCircles(A.page);
    await gotoCircles(B.page);
    const j = await joinFromInvite(B.page, invite, { handle: 'peerbee', tag: 'for-you-join' });
    expect(j.joined, `B joined A's circle: ${j.outcome}`).toBe(true);
    await expect.poll(() => forYou(A.page), { timeout: 60_000, message: 'A admitted B: a joined row' }).toContainEqual(expect.stringMatching(/^joined\|/));
    // the circle in front reads its own rows: A opens it, and the joined row is gone from Today
    await gotoCircles(A.page);
    await openCircleMatching(A.page, RE);
    await A.page.waitForTimeout(1500);
    await gotoCircles(A.page);
    await expect.poll(() => forYou(A.page), { timeout: 30_000, message: 'opening the circle read the joined row' }).not.toContainEqual(expect.stringMatching(/^joined\|/));

    await gotoCircles(B.page);
    await openCircleMatching(B.page, RE);
    await toChat(B.page);
    await sendChat(B.page, 'een regel voor jou');
    // the line arrives: its circle is in "Kringen met nieuws", and it is not in "Nieuw voor jou" (not addressed to A)
    await expect.poll(async () => { await forYou(A.page); return circlesWithNews(A.page); }, { timeout: 60_000, message: 'a line from B: its circle has news' })
      .toContainEqual(expect.stringMatching(/Voor Jou Kring/));
    expect(await forYou(A.page), 'a circle line is not addressed to A').not.toContainEqual(expect.stringMatching(/^line\|/));

    const dm = await sendDirectMessage(B.page, 'een bericht voor jou');
    expect(dm.sent, JSON.stringify(dm)).toBe(true);
    const dm2 = await sendDirectMessage(B.page, 'nog een bericht');
    expect(dm2.sent, JSON.stringify(dm2)).toBe(true);
    await expect.poll(() => forYou(A.page), { timeout: 60_000, message: 'two direct messages from B' })
      .toEqual(expect.arrayContaining([expect.stringMatching(/^dm\|.*een bericht voor jou/), expect.stringMatching(/^dm\|.*nog een bericht/)]));

    await A.page.screenshot({ path: 'test-results/for-you-rows.png' });
    // set the direct message aside: gone, and still gone after a reload
    const dmRow = A.page.locator('.circle-screen__for-you-row[data-kind="dm"]', { hasText: 'een bericht voor jou' });
    await dmRow.locator('.circle-screen__for-you-dismiss').click();
    await expect.poll(() => forYou(A.page), { timeout: 15_000 }).not.toContainEqual(expect.stringMatching(/^dm\|.*een bericht voor jou/));
    await A.page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => A.page.evaluate(() => typeof window.onderlingCall === 'function'), { timeout: 60_000 }).toBe(true);
    await expect.poll(() => forYou(A.page), { timeout: 30_000, message: 'the rest is still there after a reload' }).toContainEqual(expect.stringMatching(/^dm\|.*nog een bericht/));
    expect(await forYou(A.page), 'set aside stays aside after a reload').not.toContainEqual(expect.stringMatching(/^dm\|.*een bericht voor jou/));

    // all read: the block is gone
    await A.page.locator('.circle-screen__for-you-all').click();
    await expect.poll(() => A.page.locator('.circle-screen__block[data-block-type="forYou"]').count(), { timeout: 15_000, message: 'never an empty block' }).toBe(0);
    await A.page.screenshot({ path: 'test-results/for-you-after.png' });
  } finally {
    await teardown(peers);
  }
});
