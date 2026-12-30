/**
 * Nobody becomes a member without what they bring at the join (core joinPair.js: whose phrase may speak for them, and
 * their first person key). Without it no member can ever check their next key: from a later retire on, the others keep
 * writing to an address that person has left, and a lost device of theirs is never shut out. So the admitting device
 * refuses the join, and the joiner reads why. Over a real relay, with two composed agents.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, teardown } from './support/pairRealAgents.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

describe('a join without what the joiner brings', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.close?.(); relay = null; });
  const boot = async (label) => {
    const ref = {};
    const node = await bootRealAgentNode(label, {
      agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: new EventLog({ initial: [], muted: [] }) },
      verifyChatBinding: rosterBindingVerifier((...a) => ref.node.agent.callSkill(...a)),
    });
    ref.node = node; nodes.push(node);
    return node;
  };
  const onRoster = async (node, circleId, webid) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []).some((m) => m.webid === webid);

  it('is refused in words and leaves no member; with it, the same invite lets them in', async () => {
    relay = await startJourneyRelay();
    const ann = await boot('ann'); const bob = await boot('bob'); const cas = await boot('cas');
    await connectNodesOverRelay([ann, bob, cas], { relayUrl: relay.url });
    const { groupId } = await pairCircle(ann, bob, { name: 'Start', handle: 'bob' });

    const brings = cas.agent.joinPairFor;
    cas.agent.joinPairFor = () => null;   // an app that does not say it
    const without = await joinExistingCircle(ann, cas, { groupId, handle: 'cas' });
    expect(without.joined?.ok, JSON.stringify(without.joined)).not.toBe(true);
    expect(without.joined?.errorKey, JSON.stringify(without.joined)).toBe('circle.invite.join_pair_missing');
    expect(await onRoster(ann, groupId, cas.pubKey)).toBe(false);

    // one signed by somebody else is none
    cas.agent.joinPairFor = (c) => bob.agent.joinPairFor(c);
    const others = await joinExistingCircle(ann, cas, { groupId, handle: 'cas' });
    expect(others.joined?.errorKey, JSON.stringify(others.joined)).toBe('circle.invite.join_pair_missing');
    expect(await onRoster(ann, groupId, cas.pubKey)).toBe(false);

    cas.agent.joinPairFor = brings;
    const withIt = await joinExistingCircle(ann, cas, { groupId, handle: 'cas' });
    expect(withIt.joined?.ok, JSON.stringify(withIt.joined)).toBe(true);
    expect(await onRoster(ann, groupId, cas.pubKey)).toBe(true);
  }, 120_000);
});
