/**
 * A REMOVED MEMBER NO LONGER "SHARES A CIRCLE" WITH THIS DEVICE, IN THE SAME START. The groups index answers which
 * circles this person shares with an address (groupsIndex.js); the person-key chain is served to whoever shares one, and
 * a contact's relay scope takes the shared circles' points. Over a relay, as the shells compose it: Ann removes Bea the
 * way the members panel does (removeCircleMember), and Ann's index drops her in that circle without a restart; the
 * circle they still share keeps her. (A member who only hears of it: groupsIndexDropsWhoLeft.test.js.)
 */
import { describe, it, expect, afterEach } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { removeCircleMember } from '../src/v2/circleMembershipHygiene.js';
import { feedHouseholdRoster } from '../src/v2/householdRosterPairing.js';

describe('a member removed from a circle', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes); try { await relay?.close?.(); } catch { /* */ } nodes = []; relay = null; });

  it('no longer shares it with the admin who removed her, without a restart; the circle they still share stays', async () => {
    relay = await startJourneyRelay();
    const ann = await bootRealAgentNode('ann-gi');
    const bea = await bootRealAgentNode('bea-gi');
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
  }, 120_000);
});
