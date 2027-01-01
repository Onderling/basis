/**
 * LEAVING A CIRCLE FROM INSIDE IT LANDS ON THE CIRCLE LIST (walk 2026-12-31). The person opens their circle, goes to
 * its admin screen and taps "Leave" on their own row; after the confirm the web stayed on that admin screen, showing a
 * circle the person was no longer in (the phone went back to the circle's page). Where a leave lands is the shared
 * `whereLeaveLands`: the circle list, with no circle open.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/leave-lands-on-circles.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootPeer, teardown, gotoCircles, createCircle, reopenCircle, openMore } from './peerHarness.js';

test('leave from the admin screen lands on the circle list, no circle open', async ({ browser }) => {
  test.setTimeout(180_000);
  const A = await bootPeer(browser, 'A');
  try {
    const name = `Weg ${Date.now().toString(36).slice(-4)}`;
    await gotoCircles(A.page);
    await createCircle(A.page, name);
    await reopenCircle(A.page, new RegExp(name));
    expect(await openMore(A.page, 'admin'), 'the circle offers its admin screen').toBe(true);
    const leave = A.page.locator('.cc-admin__member-leave');
    await expect(leave.first(), 'the own row offers Leave').toBeVisible({ timeout: 20_000 });
    A.page.once('dialog', (d) => d.accept());
    await leave.first().click();
    // the admin screen's own parts are gone (its container class can stay on the shared root: not a page of its own)
    await expect(A.page.locator('.cc-admin__member-leave'), 'the admin screen of the left circle is gone').toHaveCount(0, { timeout: 20_000 });
    await expect(A.page.locator('.circle-view__back'), 'no circle page is open').toHaveCount(0);
    await expect(A.page.locator('.circle-launcher__add').first(), 'the circle list is painted (its own + Add)').toBeVisible();
    await expect(A.page.locator('[data-tab="circles"]').first(), 'the tab bar is back, on Circles').toBeVisible();
  } finally {
    await teardown([A]);
  }
});
