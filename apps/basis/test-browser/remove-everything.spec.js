/**
 * REMOVE EVERYTHING FROM THIS DEVICE, on real browser storage. The unit test pins the order (removeEverythingHere.test.js);
 * what only a browser shows: that the op through the real waist stops the page (its stop starts it again), that the start clears
 * Basis's whole part of the origin before it opens anything (the databases a running app held open included), that the
 * rest of the origin stays, and that what starts is a first start: another person, no circles.
 */
import { test, expect } from '@playwright/test';
import { bootPeer, teardown, gotoCircles, createCircle } from './peerHarness.js';
import { isBasisStorageKey } from '../src/v2/basisStorageNames.js';

const call = (page, app, op, args = {}) => page.evaluate(([a, o, g]) => window.onderlingCall(a, o, g), [app, op, args]);
const MARK = 'basis.owner-root:start-over-pending';
const FOREIGN = { 'site-cookie-consent': 'yes', 'onderling-screen:test-grant': 'kept' };
const POD_KEY = 'solidClientAuthn:currentSession';
const ISSUER_KEY = 'issuerConfig:https://login.example.test';   // the library's own name, with no prefix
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

  test('the op stops the page; the next start clears Basis\'s part of the origin and starts as someone new', async ({ browser }) => {
    A = await bootPeer(browser, 'A');
    await gotoCircles(A.page);
    const name = `Remove ${Date.now().toString(36).slice(-4)}`;
    await createCircle(A.page, name);
    const who = await whoAmI(A.page);
    expect(who, 'the webid can be read').toBeTruthy();
    await A.page.evaluate((f) => { for (const [k, v] of Object.entries(f)) window.localStorage.setItem(k, v); }, FOREIGN);
    // what a start-over keeps and a removal must not: a pod sign-in, the app's service worker, a cache
    const extras = await A.page.evaluate(async (k) => {
      window.localStorage.setItem(k[0], '{"sessionId":"s"}');
      window.localStorage.setItem(k[1], '{"issuer":"x"}');
      const reg = await navigator.serviceWorker.register('/sw.js').catch((e) => ({ error: String(e?.message ?? e) }));
      await (await caches.open('remove-everything-probe')).put('/probe', new Response('x'));
      return { reg: reg?.error ?? 'registered', workers: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).length };
    }, [POD_KEY, ISSUER_KEY]);
    expect(extras, 'a service worker and a cache are there before').toMatchObject({ reg: 'registered', workers: 1 });
    expect(extras.caches).toBeGreaterThan(0);
    const before = await storageNow(A.page);
    expect(before.dbs.length, 'a running app holds databases').toBeGreaterThan(0);

    // without the confirmation the op refuses and nothing stops
    expect(await call(A.page, 'basis', 'remove-everything-here', {})).toMatchObject({ ok: false, code: 'not-confirmed' });
    expect((await storageNow(A.page)).keys).not.toContain(MARK);

    // confirmed: the op answers, the app stops (the waist's restart stop) and nothing is cleared yet
    const answer = await call(A.page, 'basis', 'remove-everything-here', { confirmed: true });
    expect(answer, 'the op marks and asks the restart').toEqual({ ok: true, reloadRequired: true });
    await expect(A.page.locator('#cc-restart-stop'), 'the stop is painted').toBeVisible({ timeout: 30_000 });
    expect((await storageNow(A.page)).keys, 'the mark is there; nothing is cleared while the app runs').toContain(MARK);
    // the person starts again from the stop; the start finishes the removal
    const reloaded = A.page.waitForEvent('framenavigated', { timeout: 60_000 }).then(() => 'reloaded');
    await A.page.locator('#cc-restart-stop button').click();
    expect(await reloaded).toBe('reloaded');
    // the start asks once before it clears (a mark alone clears nothing)
    await A.page.locator('[data-testid="remove-at-start-yes"]').click({ timeout: 30_000 });
    await A.page.waitForFunction(() => typeof window.onderlingCall === 'function', null, { timeout: 90_000 });

    // the start answers only once it booted, so the clear is over (the page loads its waist first)
    const whoAfter = await whoAmI(A.page);
    expect(whoAfter, 'a new person starts').toBeTruthy();
    const after = await storageNow(A.page);
    for (const k of Object.keys(FOREIGN)) expect(after.keys, `${k} stays (not Basis's)`).toContain(k);
    expect(after.keys, 'the mark goes once the clear finished').not.toContain(MARK);
    expect(whoAfter, 'not the removed person').not.toBe(who);
    const circles = await call(A.page, 'household', 'listMyCircles', {}).catch(() => null);
    const names = JSON.stringify(circles ?? '');
    expect(names, 'the removed person\'s circle is gone').not.toContain(name);
    expect(after.keys, 'the pod sign-in is gone').not.toContain(POD_KEY);
    expect(after.keys, 'its issuer configuration too').not.toContain(ISSUER_KEY);
    const left = await A.page.evaluate(async () => ({
      workers: (await navigator.serviceWorker.getRegistrations()).length,
      probe: (await caches.keys()).includes('remove-everything-probe'),
    }));
    expect(left.probe, 'the caches are gone').toBe(false);
    // a start registers no worker of its own (only switching push on does), so none may be left
    expect(left.workers, 'the service worker (and its push subscription) is gone').toBe(0);
    expect(after.keys.filter((k) => !isBasisStorageKey(k)).sort(), 'only the origin\'s own keys are not Basis\'s').toEqual(Object.keys(FOREIGN).sort());
  });

  test('two tabs ask at the start; one keeps it: the other is told another tab answered, then starts as before', async ({ browser }) => {
    const B = await bootPeer(browser, 'B');
    try {
      await gotoCircles(B.page);
      const who = await whoAmI(B.page);
      expect(who, 'the webid can be read').toBeTruthy();
      const answer = await call(B.page, 'basis', 'remove-everything-here', { confirmed: true });
      expect(answer).toEqual({ ok: true, reloadRequired: true });
      // a second tab of the same browser, and the first started again: both ask
      const second = await B.context.newPage();
      await B.page.reload();
      await second.goto(B.page.url());
      await expect(B.page.locator('[data-testid="remove-at-start"]')).toBeVisible({ timeout: 60_000 });
      await expect(second.locator('[data-testid="remove-at-start"]')).toBeVisible({ timeout: 60_000 });
      // the second keeps it; the first, still asking, starts again and says that another tab answered
      await second.locator('[data-testid="remove-at-start-no"]').click();
      await expect(B.page.locator('[data-testid="remove-answered-elsewhere"]'), 'the first tab is told').toBeVisible({ timeout: 60_000 });
      await B.page.locator('[data-testid="remove-answered-elsewhere-go-on"]').click();
      expect(await whoAmI(B.page), 'kept: the same person starts').toBe(who);
      expect((await storageNow(B.page)).keys, 'the mark is gone').not.toContain(MARK);
    } finally {
      await teardown([B]);
    }
  });
});
