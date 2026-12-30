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
import { bootPeers, teardown, gotoCircles, openCircleMatching, getInvite, joinFromInvite, toChat, sendChat, readBubbles, tileNames } from './peerHarness.js';
import { createWithStorage } from './podWalk.js';
import { featureOn, listReaches, taskReaches, proposalDecided } from './circleUse.js';
import { CIRCLE_TEMPLATES } from '../src/v2/circleTemplates.js';
import { CREATE_KIND_CHOICES } from '../src/core/wizards/createGroupState.js';

const R1 = process.env.PEER_TEST_RELAY || '';
test.skip(!R1, 'needs PEER_TEST_PORT + PEER_TEST_RELAY');
test.setTimeout(420_000);

const presetOf = (kind) => CIRCLE_TEMPLATES[kind] ?? CIRCLE_TEMPLATES._default;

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

      // a list and a task: reach the member when on, refused when off (circleUse.js, shared with the shared-pod walk)
      const what = `${kind} circle`;
      await listReaches(A, B, gid, `Lijst ${kind}`, { on: !!features.lists, what });
      await taskReaches(A, B, gid, `taak ${kind}`, { on: !!features.tasks, what });

      // a decision: the member proposes a settings change, the founder takes it over, and it is the circle's on both
      await proposalDecided(A, B, gid, re, { what });
    } finally {
      await teardown(peers);
    }
  });
}
