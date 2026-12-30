/**
 * THE PHONE'S ONE AGENT CALL SEALS A BOARD WRITE, whichever door it came through: a typed post and the admin page's
 * announcement in a circle the wizard made (sealed) are stored sealed, and a typed read shows the words again. The admin
 * page and the composer both call the bundle's `callSkill`, as here.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { isSealed } from '@onderling/pod-client';
import { startJourneyRelay } from '../../basis/test/support/testRelay.js';
import { createCircle, joinExistingCircle, until } from '../../basis/test/support/pairRealAgents.js';
import { policyPatchFromState } from '../../basis/src/core/wizards/createGroupState.js';
import { bootMobileNode } from './support/mobileNode.js';

describe('a board write on the phone, past the board\'s own screen', () => {
  let relay; let anna; let bram;
  afterAll(async () => {
    for (const n of [anna, bram]) { try { await n?.dispose?.(); } catch { /* */ } }
    try { await relay?.close?.(); } catch { /* */ }
  });

  it('is stored sealed, answered in the person\'s words, and readable again', async () => {
    let G;
    relay = await startJourneyRelay();
    anna = await bootMobileNode({ name: 'anna', relayUrl: relay.url });
    const { state } = await createCircle(anna, { setId: (id) => { G = id; }, name: 'Zegel', handle: 'anna' });
    await anna.persistPolicy(G, policyPatchFromState(state));
    await anna.openCircle(G);

    const typed = await anna.callSkill('pinboard', 'postRequest', { text: 'ladder', groupId: G, requiredSkills: ['ladder'], categoryId: 'tools' });
    expect(typed?.ok, JSON.stringify(typed)).toBe(true);
    expect(typed.message).toContain('ladder');
    const said = await anna.callSkill('pinboard', 'postAnnouncement', { groupId: G, text: 'vergadering' });
    expect(said?.error, JSON.stringify(said)).toBeUndefined();

    const mine = ({ items }) => items.filter((i) => i.groupId === G || i.source?.groupId === G);
    const stored = mine(await anna.agent.callSkill('pinboard', 'listOpenRequests', {}));   // under the phone's own call
    expect(stored).toHaveLength(2);
    expect(stored.map((i) => isSealed(i.text)), JSON.stringify(stored.map((i) => i.text))).toEqual([true, true]);
    expect(JSON.stringify(stored), 'no word of a post is readable anywhere in what is stored').not.toMatch(/ladder|vergadering|"tools"/);
    const read = mine(await anna.callSkill('pinboard', 'listOpenRequests', {}));
    expect(read.map((i) => i.text).sort()).toEqual(['ladder', 'vergadering']);
    expect(read.find((i) => i.text === 'ladder').requiredSkills, 'the labels are back for the matcher').toEqual(['ladder']);
  }, 60_000);

  it('a sealed post that arrives meets what the other person offers', async () => {
    let G;
    await anna.dispose();
    anna = await bootMobileNode({ name: 'anna', relayUrl: relay.url });
    const { state } = await createCircle(anna, { setId: (id) => { G = id; }, name: 'Klussen', handle: 'anna' });
    await anna.persistPolicy(G, policyPatchFromState(state));
    await anna.openCircle(G);
    await anna.bundle.registerCirclePresence?.([G]);
    bram = await bootMobileNode({ name: 'bram', relayUrl: relay.url });
    bram.sendPeerRedeem = bram.bundle.sendPeerRedeem;
    bram.onJoined = bram.bundle.onCircleJoined;
    expect((await joinExistingCircle(anna, bram, { groupId: G, handle: 'bram' })).joined?.ok).toBe(true);
    await bram.openCircle(G);
    expect(await until(async () => (await bram.canSeal(G)) || null, { timeout: 30_000, step: 500 }), 'Bram holds the key').toBe(true);
    expect(await bram.callSkill('agents', 'setProfileDriver', { id: 'default', key: 'boor', kind: 'offering', text: 'boormachine uitlenen', tags: '' })).toMatchObject({ ok: true });

    const posted = await anna.callSkill('pinboard', 'postRequest', { text: 'Heeft iemand een boormachine?', intent: 'ask', groupId: G, requiredSkills: ['boormachine'] });
    expect(posted?.ok, JSON.stringify(posted)).toBe(true);
    const note = await until(async () => bram.eventLog.query({}).find((e) => e.payload?.driverMatch) ?? null, { timeout: 30_000, step: 500 });
    expect(note, 'the match on Bram\'s phone').toBeTruthy();
    expect(JSON.stringify(note)).not.toContain('fp1:');
  }, 120_000);
});
