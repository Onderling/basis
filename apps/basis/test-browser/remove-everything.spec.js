/**
 * REMOVE EVERYTHING FROM THIS DEVICE, on real browser storage. The unit test pins the order (removeEverythingHere.test.js);
 * what only a browser shows: that the op through the real waist stops the page and reloads it, that the start clears
 * Basis's whole part of the origin before it opens anything (the databases a running app held open included), that the
 * rest of the origin stays, and that what starts is a first start: another person, no circles.
 */
import { test, expect } from '@playwright/test';
import { bootPeer, teardown, gotoCircles, createCircle } from './peerHarness.js';
import { isBasisStorageKey } from '../src/v2/basisStorageNames.js';

const call = (page, app, op, args = {}) => page.evaluate(([a, o, g]) => window.onderlingCall(a, o, g), [app, op, args]);
const MARK = 'basis.owner-root:start-over-pending';
const FOREIGN = { 'site-cookie-consent': 'yes', 'onderling-screen:test-grant': 'kept' };
const storageNow = (page) => page.evaluate(async () => ({
  keys: Object.keys(window.localStorage),
  dbs: ((await indexedDB.databases?.()) ?? []).map((d) => d.name),
}));
const whoAmI = async (page) => {
  for (let i = 0; i < 90; i += 1) {
    try { const w = (await call(page, 'pinboard', 'whoAmI', {}))?.webid; if (w) return w; } catch { /* booting */ }
    await new Promise((r) => { setTimeout(r, 1000); });
  }
  return null;
};

test.describe('remove everything from this device', () => {
  test.setTimeout(180_000);
  let A = null;
  test.afterAll(async () => { await teardown([A].filter(Boolean)); });

  test('the op stops and reloads the page; the start clears Basis\'s part of the origin and starts as someone new', async ({ browser }) => {
    A = await bootPeer(browser, 'A');
    await gotoCircles(A.page);
    const name = `Remove ${Date.now().toString(36).slice(-4)}`;
    await createCircle(A.page, name);
    const who = await whoAmI(A.page);
    expect(who, 'the webid can be read').toBeTruthy();
    await A.page.evaluate((f) => { for (const [k, v] of Object.entries(f)) window.localStorage.setItem(k, v); }, FOREIGN);
    const before = await storageNow(A.page);
    expect(before.dbs.length, 'a running app holds databases').toBeGreaterThan(0);

    // without the confirmation the op refuses and nothing stops
    expect(await call(A.page, 'basis', 'remove-everything-here', {})).toMatchObject({ ok: false, code: 'not-confirmed' });
    expect((await storageNow(A.page)).keys).not.toContain(MARK);

    // confirmed: the page reloads (the restart the op asks), and the start finishes the removal
    const reloaded = A.page.waitForEvent('framenavigated', { timeout: 60_000 }).then(() => 'reloaded');
    const answer = await call(A.page, 'basis', 'remove-everything-here', { confirmed: true }).catch((e) => ({ navigated: String(e?.message ?? e) }));
    expect(answer?.ok === true || !!answer?.navigated, `the op answered ok or the page went (${JSON.stringify(answer)?.slice(0, 160)})`).toBe(true);
    expect(await reloaded).toBe('reloaded');
    await A.page.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 90_000 });

    const after = await storageNow(A.page);
    for (const k of Object.keys(FOREIGN)) expect(after.keys, `${k} stays (not Basis's)`).toContain(k);
    expect(after.keys, 'the mark goes once the clear finished').not.toContain(MARK);
    const whoAfter = await whoAmI(A.page);
    expect(whoAfter, 'a new person starts').toBeTruthy();
    expect(whoAfter, 'not the removed person').not.toBe(who);
    const circles = await call(A.page, 'household', 'listMyCircles', {}).catch(() => null);
    const names = JSON.stringify(circles ?? '');
    expect(names, 'the removed person\'s circle is gone').not.toContain(name);
    expect(after.keys.filter((k) => !isBasisStorageKey(k)).sort(), 'only the origin\'s own keys are not Basis\'s').toEqual(Object.keys(FOREIGN).sort());
  });
});
