/**
 * A SETTINGS CHANGE THAT ARRIVES WHILE THE CIRCLE IS OPEN CHANGES ITS TABS THERE. A walk on the phone (features by
 * proposal and vote) found the Tasks tab coming only after leaving the circle and opening it again: the arriving policy
 * was written to this device's store, and the open circle kept the tabs it had read on opening.
 *
 * Two web apps over a local relay: A (the admin) switches Lists in the circle's settings; B has the circle open and,
 * without leaving it, gains or loses the Lists tab as the circle's policy now says, and what B was typing stays.
 *
 *   PEER_TEST_PORT=5273 PEER_TEST_RELAY=ws://127.0.0.1:8797 npx playwright test --project=relay test-browser/walk-arriving-policy-tabs.spec.js
 */
import { itemsKindTab } from './helpers.js';
import { test, expect } from '@playwright/test';
import { bootPeer, teardown, pair, openMore, openCircleMatching, log } from './peerHarness.js';
import { circleIds } from './contactsWalk.js';

const R1 = process.env.PEER_TEST_RELAY || '';
test.skip(!R1, 'needs PEER_TEST_PORT + PEER_TEST_RELAY');

const inCircle = async (page) => { if (!(await page.locator('.circle-view__more').count())) await openCircleMatching(page, /tabblad/i); };
const listsOn = (page, circleId) => page.evaluate(async (cid) => {
  try { const p = await window.onderlingCirclePolicy?.get(cid); return p?.features?.lists === true; } catch { return null; }
}, circleId);

test('an admin\'s settings change reaches a member\'s open circle: the tab follows without leaving', async ({ browser }) => {
  test.setTimeout(420_000);
  let A = null; let B = null;
  try {
    A = await bootPeer(browser, 'A'); B = await bootPeer(browser, 'B');
    const p = await pair(A, B, { name: 'Tabblad', re: /tabblad/i, handle: 'bea' });
    expect(p.joined, `B joined: ${p.outcome}`).toBe(true);
    const circle = (await circleIds(A.page)).find((id) => !/^pair-|^cc-help$/.test(String(id)));

    // B opens the circle and stays there
    await inCircle(B.page);
    const tabB = itemsKindTab(B.page, 'lists');
    await expect.poll(() => listsOn(B.page, circle), { timeout: 90_000, message: 'B holds the circle\'s policy' }).not.toBeNull();
    const was = await listsOn(B.page, circle);
    await expect(tabB, 'B\'s tabs agree with its policy before the change').toHaveCount(was ? 1 : 0, { timeout: 15_000 });
    log('STEP1 B has the circle open', 'PASS', `lists ${was}`);
    // …and is half-way through a message: what they typed must survive the change arriving
    const composer = B.page.locator('.circle-view__composer-input');
    await composer.fill('half a sentence');

    // A (the admin) switches Lists and saves
    await inCircle(A.page);
    expect(await openMore(A.page, 'settings')).toBe(true);
    const box = A.page.locator('input[data-feature="lists"]');
    await expect(box).toBeVisible({ timeout: 10_000 });
    if (was) await box.uncheck(); else await box.check();
    await A.page.locator('.circle-settings__save').click();
    await expect.poll(() => listsOn(A.page, circle), { timeout: 30_000 }).toBe(!was);
    log('STEP2 the admin switched Lists', 'PASS', `→ ${!was}`);

    // B: the policy arrives, and the open circle's tabs follow it, without B leaving the circle
    await expect.poll(() => listsOn(B.page, circle), { timeout: 120_000, message: 'B holds the change' }).toBe(!was);
    await expect(tabB, 'the open circle\'s tabs follow the arrived policy').toHaveCount(was ? 0 : 1, { timeout: 15_000 });
    await expect(B.page.locator('.circle-view__composer-input'), 'what B was typing is still there').toHaveValue('half a sentence');
    log('STEP3 B\'s open circle follows, the typed text kept', 'PASS', '');
  } finally {
    await teardown([A, B].filter(Boolean));
  }
});
