/**
 * WHAT IS OVER IS NOT TOLD AS NEWS. A signed statement carries no time, so this device's log dates it when it lands: a
 * phone that was restored, or was off for a week, catches up on an old removal and an old decision today. "You were
 * removed" is said only while the circle's own member list says the person is out, and "A decision opened" only while
 * that decision is open. Two composed agents over a real relay; the conversation is the shells' own projection.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { normalizeCircleMembers } from '@onderling/kring-host/circleMembers';
import { EventLog } from '../src/eventLog.js';
import { chatRows } from '../src/v2/circleStream.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, until, teardown } from './support/pairRealAgents.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

const REMOVED = 'circle.membership.you_were_removed';

describe('an old removal, caught up after the person is back', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.close?.(); relay = null; });
  const boot = async (label) => {
    const ref = {};
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const node = await bootRealAgentNode(label, {
      agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog },
      verifyChatBinding: rosterBindingVerifier((...a) => ref.node.agent.callSkill(...a)),
    });
    ref.node = node; node.deviceLog = deviceLog; nodes.push(node);
    return node;
  };

  it('is said while they are out, and not once they are in again', async () => {
    relay = await startJourneyRelay();
    const ann = await boot('ann'); const bob = await boot('bob');
    await connectNodesOverRelay([ann, bob], { relayUrl: relay.url });
    const { groupId } = await pairCircle(ann, bob, { name: 'Start', handle: 'bob' });
    const evicted = () => bob.deviceLog.query({}).some((e) => e?.payload?.body?.kind === 'evict' && e.payload.body.subject === bob.pubKey);
    const said = async () => chatRows({
      events: bob.deviceLog.query({ excludeMuted: true }), circleId: groupId, viewerId: bob.pubKey, t: (k) => k,
      members: normalizeCircleMembers(await bob.agent.callSkill('pinboard', 'listGroupMembers', { groupId })),
    }).filter((r) => r.event?.payload?.text === REMOVED).length;

    expect((await ann.agent.callSkill('pinboard', 'removeMember', { groupId, memberWebid: bob.pubKey }))?.revoked).toBe(true);
    expect(await until(async () => (evicted() && (await said()) === 1 ? true : null), { timeout: 20_000, step: 200 }), 'a real removal is said').toBe(true);

    await ann.agent.callSkill('pinboard', 'rotateMyGroupCode', { groupId });
    const back = await joinExistingCircle(ann, bob, { groupId, handle: 'bob' });
    expect(back.joined?.ok, JSON.stringify(back.joined)).toBe(true);
    expect(await until(async () => ((await said()) === 0 ? true : null), { timeout: 20_000, step: 200 }), 'the old removal is still told to someone who is in').toBe(true);
    expect(evicted(), 'the removal itself stays on the log').toBe(true);
  }, 120_000);
});
