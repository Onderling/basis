/**
 * A REMOVED MEMBER NO LONGER "SHARES A CIRCLE" WITH THIS DEVICE, IN THE SAME START. The groups index answers which
 * circles this person shares with an address (groupsIndex.js); the person-key chain is served to whoever shares one, and
 * a contact's relay scope takes the shared circles' points. Over a relay, as the shells compose it: Ann removes Bea the
 * way the members panel does (removeCircleMember), and Ann's index drops her in that circle without a restart; the
 * circle they still share keeps her. On Bea's own device the circle leaves her index too, until she is let in again. (A member who only hears of it: groupsIndexDropsWhoLeft.test.js.)
 */
import { describe, it, expect, afterEach } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { removeCircleMember } from '../src/v2/circleMembershipHygiene.js';
import { feedHouseholdRoster, bindCircleAddressKeysFor, reindexCircle, makeCircleReachable } from '../src/v2/householdRosterPairing.js';

describe('a member removed from a circle', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes); try { await relay?.close?.(); } catch { /* */ } nodes = []; relay = null; });

  it('no longer shares it with the admin who removed her, without a restart; the circle they still share stays', async () => {
    relay = await startJourneyRelay();
    const ann = await bootRealAgentNode('ann-gi', { itemsLane: true });
    const bea = await bootRealAgentNode('bea-gi', { itemsLane: true });
    nodes = [ann, bea];
    await connectNodesOverRelay([ann, bea], { relayUrl: relay.url });
    const out = (await pairCircle(ann, bea, { name: 'Out', handle: 'bea' })).groupId;
    const stays = (await pairCircle(ann, bea, { name: 'Stays', handle: 'bea' })).groupId;
    await bindCircleAddresses([ann, bea], out, stays);
    for (const c of [out, stays]) await feedHouseholdRoster({ agent: ann.agent, circleId: c });   // Ann opens both
    const shared = () => ann.agent._circleGroupsIndex.groupsFor(bea.pubKey);
    expect(await until(() => (shared().includes(out) && shared().includes(stays) ? true : null), { timeout: 30_000, step: 200 }),
      `Ann's index never had Bea in both circles: ${JSON.stringify(shared())}`).toBe(true);

    await removeCircleMember({ agent: ann.agent, callSkill: (...a) => ann.agent.callSkill(...a), circleId: out, memberWebid: bea.pubKey });
    expect(await until(() => (!shared().includes(out) ? true : null), { timeout: 30_000, step: 200 }),
      `Bea still shares the circle she was removed from: ${JSON.stringify(shared())}`).toBe(true);
    expect(shared(), 'the circle they still share keeps her').toEqual([stays]);

    // HER side: once the removal has landed there, no read of the circle puts Ann back; let in again, they share it again
    const hers = () => bea.agent._circleGroupsIndex.groupsFor(ann.pubKey);
    const removedHere = async () => ((await bea.agent.callSkill('pinboard', 'listMyCircles', {}))?.removed ?? []).some((c) => c.id === out);
    expect(await until(async () => ((await removedHere()) ? true : null), { timeout: 30_000, step: 200 }), 'Bea never heard of her removal').toBe(true);
    for (const write of [bindCircleAddressKeysFor, feedHouseholdRoster, reindexCircle]) {
      await write({ agent: bea.agent, circleId: out });
      expect(hers(), `${write.name} put the circle she was removed from back`).not.toContain(out);
    }
    expect((await ann.agent.callSkill('pinboard', 'rotateMyGroupCode', { groupId: out }))?.code, 'no new invite').toBeTruthy();   // the old one refuses her
    const again = await joinExistingCircle(ann, bea, { groupId: out, handle: 'bea' });
    expect(again.joined?.ok, JSON.stringify(again.joined)).toBe(true);
    await makeCircleReachable({   // what a shell does after a join
      agent: bea.agent, circleId: out, registerCirclePresence: async () => { await bindCircleAddresses([bea], out); },
      pullLanes: (cid) => bea.membershipCatchUp?.requestCircle(cid, { callSkill: (app, op, args) => bea.agent.callSkill(app, op, args) }),
    });
    expect(await until(() => (hers().includes(out) ? true : null), { timeout: 30_000, step: 250 }), 'let in again, the circle stayed out of her index').toBe(true);
  }, 120_000);
});
