/**
 * THE PHONE'S ONE AGENT CALL SEALS A BOARD WRITE, whichever door it came through: a typed post and the admin page's
 * announcement in a circle the wizard made (sealed) are stored sealed, and a typed read shows the words again. The admin
 * page and the composer both call the bundle's `callSkill`, as here.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { isSealed } from '@onderling/pod-client';
import { startJourneyRelay } from '../../basis/test/support/testRelay.js';
import { createCircle } from '../../basis/test/support/pairRealAgents.js';
import { policyPatchFromState } from '../../basis/src/core/wizards/createGroupState.js';
import { bootMobileNode } from './support/mobileNode.js';

describe('a board write on the phone, past the board\'s own screen', () => {
  let relay; let anna;
  afterAll(async () => {
    try { await anna?.dispose?.(); } catch { /* */ }
    try { await relay?.close?.(); } catch { /* */ }
  });

  it('is stored sealed, answered in the person\'s words, and readable again', async () => {
    let G;
    relay = await startJourneyRelay();
    anna = await bootMobileNode({ name: 'anna', relayUrl: relay.url });
    const { state } = await createCircle(anna, { setId: (id) => { G = id; }, name: 'Zegel', handle: 'anna' });
    await anna.persistPolicy(G, policyPatchFromState(state));
    await anna.openCircle(G);

    const typed = await anna.callSkill('pinboard', 'postRequest', { text: 'ladder', groupId: G });
    expect(typed?.ok, JSON.stringify(typed)).toBe(true);
    expect(typed.message).toContain('ladder');
    const said = await anna.callSkill('pinboard', 'postAnnouncement', { groupId: G, text: 'vergadering' });
    expect(said?.error, JSON.stringify(said)).toBeUndefined();

    const mine = ({ items }) => items.filter((i) => i.groupId === G || i.source?.groupId === G);
    const stored = mine(await anna.agent.callSkill('pinboard', 'listOpenRequests', {}));   // under the phone's own call
    expect(stored).toHaveLength(2);
    expect(stored.map((i) => isSealed(i.text)), JSON.stringify(stored.map((i) => i.text))).toEqual([true, true]);
    const read = mine(await anna.callSkill('pinboard', 'listOpenRequests', {}));
    expect(read.map((i) => i.text).sort()).toEqual(['ladder', 'vergadering']);
  }, 60_000);
});
