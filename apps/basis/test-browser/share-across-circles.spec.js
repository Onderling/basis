/**
 * SHARE A LIST FROM ONE CIRCLE INTO ANOTHER, AND STOP SHARING IT, on the real web app. The share ops read a circle's
 * store; since lists moved onto the circle's own store, the web's lists service has no private registry, and every
 * share answered 'no-stores' (the shared-items list empty, the outbound list empty) while no browser test saw it. This
 * one does what a person does: sharing opened in the first circle's settings, a list made there, `/shareitem` typed
 * there, `/shared` read in the other, and the first circle's admin screen listing the share with "Stop sharing" (the
 * tap itself is the second test, waiting on a decision: see its note).
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/share-across-circles.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootPeer, teardown, gotoCircles, createCircle, reopenCircle, sendChat, readBubbles, openMore } from './peerHarness.js';

const call = (page, app, op, args = {}) => page.evaluate(([a, o, g]) => window.onderlingCall(a, o, g), [app, op, args]);
const circleIdNamed = async (page, name) => {
  const r = await call(page, 'pinboard', 'listMyCircles', {});
  const ids = (r?.circles ?? []).map((c) => (typeof c === 'string' ? c : c?.id));
  return ids.find((id) => r?.names?.[id] === name) ?? null;
};
// the bubbles the line added (the share's note, the /shared note), so an earlier note cannot answer for a later one
const newBubbles = async (page, before) => (await readBubbles(page)).slice(before.length);

test.describe('share a list across circles (web)', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(240_000);
  let A = null;
  let FROM = null; let TO = null; let LIST = null; let listId = null;
  test.afterAll(async () => { await teardown([A].filter(Boolean)); });

  test('a list shared from one circle is in the other\'s shared items and in the first one\'s outbound list', async ({ browser }) => {
    const tag = Date.now().toString(36).slice(-4);
    FROM = `Eigen ${tag}`; TO = `Samen ${tag}`; LIST = `Te delen ${tag}`;
    A = await bootPeer(browser, 'A');
    await gotoCircles(A.page);
    await createCircle(A.page, FROM);
    await gotoCircles(A.page);
    await createCircle(A.page, TO);
    const fromId = await circleIdNamed(A.page, FROM);
    const toId = await circleIdNamed(A.page, TO);
    expect(fromId && toId, `both circles are listed (${fromId}, ${toId})`).toBeTruthy();
    const made = await call(A.page, 'lists', 'createList', { circleId: fromId, text: LIST });
    listId = made?.itemId ?? null;
    expect(listId, `createList answered ${JSON.stringify(made)?.slice(0, 200)}`).toBeTruthy();

    // 0 · the circle the list is in opens sharing (a new circle has it closed): its settings, "canonical", save. That is
    // the posture whose share can be stopped in place (the admin screen offers "Stop sharing" only for it).
    await reopenCircle(A.page, new RegExp(FROM));
    await A.page.locator('.circle-view__more').click();
    await A.page.locator('.circle-view__more-item[data-action="settings"]').click();
    const canonical = A.page.locator('input[name="sharePosture"][value="canonical"]');
    await expect(canonical, 'the circle settings hold the share posture').toHaveCount(1, { timeout: 10_000 });
    // it sits in the folded "advanced" group: opened as a person opens it
    const advanced = A.page.locator('details', { has: canonical });
    if (!(await advanced.evaluate((d) => d.open).catch(() => true))) await advanced.locator('summary').first().click();
    await expect(canonical, 'the advanced group shows the share posture').toBeVisible({ timeout: 10_000 });
    await canonical.check();
    // and its content unsealed at rest (p0): a sealed circle (the household default, p2) shares only with a pod signed in,
    // which this run has none of; the share path the regression broke is the same either way
    const unsealed = A.page.locator('input[name="storagePosture"][value="p0"]');
    const advancedStorage = A.page.locator('details', { has: unsealed });
    if (await advancedStorage.count() && !(await advancedStorage.evaluate((d) => d.open).catch(() => true))) await advancedStorage.locator('summary').first().click();
    await unsealed.check();
    await A.page.locator('.circle-settings__save').click();
    await expect.poll(async () => (await A.page.locator('.cc-act-state').getAttribute('data-state').catch(() => null)), { timeout: 15_000 }).toBe('done');
    const saved = await A.page.evaluate((cid) => window.onderlingCirclePolicy.get(cid), fromId);
    expect([saved?.sharePosture, saved?.storagePosture], 'the postures are saved').toEqual(['canonical', 'p0']);

    // 1 · SHARE: typed in the circle the list is in
    await reopenCircle(A.page, new RegExp(FROM));
    let before = await readBubbles(A.page);
    await sendChat(A.page, `/shareitem ${listId} to ${toId}`, 4000);
    const said = (await newBubbles(A.page, before)).join(' | ');
    expect(said, 'the share is said as done (not "no-stores")').toContain(listId);
    expect(said).not.toMatch(/no-stores|mislukt|failed/i);

    // 2 · THE OTHER CIRCLE HAS IT: its shared items name the list
    await reopenCircle(A.page, new RegExp(TO));
    before = await readBubbles(A.page);
    await sendChat(A.page, '/shared', 4000);
    expect((await newBubbles(A.page, before)).join(' | '), 'the target circle\'s shared items hold the list').toContain(LIST);

    // 3 · THE FIRST CIRCLE LISTS IT AS SHARED OUT, with "Stop sharing" (the outbound list was empty as well)
    await reopenCircle(A.page, new RegExp(FROM));
    await openMore(A.page, 'admin');
    const row = A.page.locator(`.cc-admin__share[data-item-id="${listId}"]`);
    await expect(row, 'the admin screen lists the outbound share').toBeVisible({ timeout: 20_000 });
    await expect(row.locator('.cc-admin__share-stop'), 'with its "Stop sharing" button').toBeVisible();
  });

  // FIXME (put to the coordinator 2026-12-28): with no pod signed in there is no share enforcement, so a canonical
  // share is a plain `shared-ref` (it works, test 1), but `revokeItemShare` refuses without that enforcement
  // ('no-canonical-enforcement'): on the memory path "Stop sharing" cannot take back what it shared. What a stop may
  // promise without a key rotation is a decision, not a spec's; this test runs once that is built.
  test.fixme('stop sharing takes it out of the other circle', async () => {
    await reopenCircle(A.page, new RegExp(FROM));
    await openMore(A.page, 'admin');
    const row = A.page.locator(`.cc-admin__share[data-item-id="${listId}"]`);
    await row.locator('.cc-admin__share-stop').click();
    const notice = A.page.locator('.cc-admin__notice');
    await expect(notice, 'stop sharing says what it did').toBeVisible({ timeout: 20_000 });
    const noticeSaid = await notice.textContent();
    await expect(row, `the share is gone from the outbound list (the notice: ${noticeSaid})`).toHaveCount(0, { timeout: 20_000 });

    // 4 · the other circle no longer has it
    await reopenCircle(A.page, new RegExp(TO));
    const before = await readBubbles(A.page);
    await sendChat(A.page, '/shared', 4000);
    expect((await newBubbles(A.page, before)).join(' | '), 'after stop sharing the target circle has nothing shared').not.toContain(LIST);
  });
});
