/**
 * EACH CIRCLE KIND, MADE FROM ITS PRESET AND USED — two real apps over the relay, one case per kind the wizard offers.
 *
 * The founder makes the circle in the wizard with the kind picked, a member joins by the invite, and then the circle is
 * used as its preset says it can be: every feature the preset turns on (chat, a list, a task) reaches the other member,
 * every one it turns off is refused, and a member's settings proposal is accepted by the founder and reaches the member.
 * What the preset says is read from the preset itself (circleTemplates.js), so a preset that breaks a feature it turns
 * on fails here, whichever kind it is.
 *
 *   PEER_TEST_PORT=5273 PEER_TEST_RELAY=ws://127.0.0.1:8788 npx playwright test --project=relay test-browser/walk-circle-kinds.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootPeers, teardown, gotoCircles, openCircleMatching, getInvite, joinFromInvite, toChat, sendChat, readBubbles, tileNames, openMore } from './peerHarness.js';
import { call, createWithStorage } from './podWalk.js';
import { CIRCLE_TEMPLATES } from '../src/v2/circleTemplates.js';
import { CREATE_KIND_CHOICES } from '../src/core/wizards/createGroupState.js';

const R1 = process.env.PEER_TEST_RELAY || '';
test.skip(!R1, 'needs PEER_TEST_PORT + PEER_TEST_RELAY');
test.setTimeout(420_000);

// a PERSON's act, as a tap on a button makes it: the door the circle's switches are asked at (circleActGate.js)
const tap = (page, app, opId, args = {}) => page.evaluate(([a, o, g]) => window.onderlingCall?.(a, o, g, { door: 'tap' }), [app, opId, args]);
const presetOf = (kind) => CIRCLE_TEMPLATES[kind] ?? CIRCLE_TEMPLATES._default;
const refused = (r) => !!(r?.error || r?.ok === false || r?.refused);
const featureOn = (page, circleId, f) => page.evaluate(async ({ cid, f }) => {
  try { const p = await window.onderlingCirclePolicy?.get(cid); return p?.features?.[f] === true; } catch { return null; }
}, { cid: circleId, f });

for (const kind of CREATE_KIND_CHOICES) {
  test(`${kind}: made from its preset, a member uses what it turns on, is refused what it turns off, and a proposal is decided`, async ({ browser }) => {
    const features = presetOf(kind).features ?? {};
    const peers = await bootPeers(browser, 2);
    const [A, B] = peers;
    try {
      const name = `Soort ${kind}`;
      const re = new RegExp(name, 'i');
      const gid = await createWithStorage(A.page, name, { storage: 'none', kind });
      await A.page.reload();
      await expect.poll(async () => { await gotoCircles(A.page); return (await tileNames(A.page)).some((t) => re.test(t)); },
        { timeout: 60_000, intervals: [2000], message: "the new circle is not on the founder's launcher" }).toBe(true);
      await openCircleMatching(A.page, re);
      const invite = await getInvite(A.page);
      expect(invite, 'the founder can invite').toBeTruthy();
      await gotoCircles(B.page);
      const joined = await joinFromInvite(B.page, invite, { handle: 'bram' });
      expect(joined.joined, JSON.stringify(joined)).toBe(true);
      await expect.poll(async () => { await gotoCircles(B.page); return (await tileNames(B.page)).some((t) => re.test(t)); },
        { timeout: 60_000, intervals: [2000], message: "the joined circle is not on the member's launcher" }).toBe(true);

      // the circle carries its preset's features on both devices
      for (const [f, on] of Object.entries(features)) {
        if (f === 'chat') continue;   // chat is derived from the circle's conversation kinds, not stored as itself
        await expect.poll(() => featureOn(B.page, gid, f), { timeout: 60_000, message: `the member's ${kind} circle has ${f} ${on ? 'on' : 'off'}` }).toBe(on === true);
      }

      // chat: a line reaches the member where the preset turns it on
      if (features.chat) {
        await gotoCircles(A.page); await openCircleMatching(A.page, re); await toChat(A.page);
        const line = `REGEL-${kind}`;
        await sendChat(A.page, line);
        await openCircleMatching(B.page, re); await toChat(B.page);
        await expect.poll(async () => (await readBubbles(B.page)).some((t) => t.includes(line)),
          { timeout: 60_000, intervals: [2500], message: `the member reads the chat line in a ${kind} circle` }).toBe(true);
      }

      // a list: reaches the member when on, refused when off
      const listMade = await tap(A.page, 'lists', 'createList', { text: `Lijst ${kind}`, circleId: gid });
      if (features.lists) {
        expect(refused(listMade), `a list in a ${kind} circle: ${JSON.stringify(listMade)?.slice(0, 200)}`).toBe(false);
        await expect.poll(async () => JSON.stringify(await call(B.page, 'lists', 'listLists', { circleId: gid })).includes(`Lijst ${kind}`),
          { timeout: 60_000, intervals: [2000], message: `the member does not have the list in a ${kind} circle` }).toBe(true);
      } else {
        expect(refused(listMade), `a ${kind} circle has lists off, yet a list was made: ${JSON.stringify(listMade)?.slice(0, 200)}`).toBe(true);
      }

      // a task: reaches the member when on, refused when off
      const taskMade = await tap(A.page, 'tasks', 'addTask', { circleId: gid, text: `taak ${kind}` });
      if (features.tasks) {
        expect(refused(taskMade), `a task in a ${kind} circle: ${JSON.stringify(taskMade)?.slice(0, 200)}`).toBe(false);
        await expect.poll(async () => ((await call(B.page, 'tasks', 'listOpen', { circleId: gid }))?.items ?? []).some((r) => r.text === `taak ${kind}`),
          { timeout: 60_000, intervals: [2000], message: `the member does not have the task in a ${kind} circle` }).toBe(true);
      } else {
        expect(refused(taskMade), `a ${kind} circle has tasks off, yet a task was made: ${JSON.stringify(taskMade)?.slice(0, 200)}`).toBe(true);
      }

      // a decision: the member proposes a settings change, the founder takes it over, and it is the circle's on both
      const inCircle = async (page) => { if (!(await page.locator('.circle-view__more').count())) await openCircleMatching(page, re); };
      await gotoCircles(B.page); await inCircle(B.page);
      expect(await openMore(B.page, 'settings')).toBe(true);
      const save = B.page.locator('.circle-settings__save');
      await expect(save, "a member's Save proposes").toHaveAttribute('data-propose', 'true', { timeout: 30_000 });
      const box = B.page.locator('input[data-feature]:not([data-feature="chat"])').first();
      const feature = await box.getAttribute('data-feature');
      const was = await box.isChecked();
      if (was) await box.uncheck(); else await box.check();
      await save.click();
      await expect(B.page.locator('.cc-act-state[data-state="done"]')).toContainText(/Voorstel verstuurd|Proposal sent/, { timeout: 10_000 });
      await gotoCircles(A.page); await inCircle(A.page);
      await expect.poll(async () => {
        if (await A.page.locator('.circle-settings__back').count()) await A.page.locator('.circle-settings__back').first().click();
        await A.page.waitForTimeout(500);
        await inCircle(A.page);
        await openMore(A.page, 'settings');
        return A.page.locator('.circle-settings__proposal-yes').count();
      }, { timeout: 150_000, intervals: [5_000], message: `the founder is not asked about the member's proposal in a ${kind} circle` }).toBeGreaterThan(0);
      await A.page.locator('.circle-settings__proposal-yes').first().click();
      await expect.poll(() => featureOn(B.page, gid, feature), { timeout: 120_000, message: `the decided change did not reach the member in a ${kind} circle` }).toBe(!was);
    } finally {
      await teardown(peers);
    }
  });
}
