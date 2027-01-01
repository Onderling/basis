/**
 * One who was put out of a sealed circle and let in again, on the same address, reads what is sealed with the key of now.
 * Put out by the owner, and by another admin: then the owner's device still names them in its list in memory, and the
 * key file does not.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { readKeyChain, openAcrossKeyChain, makeOpener } from '@onderling/pod-client';
import { EventLog } from '../src/eventLog.js';
import { strategyFromKeyLog } from '../src/v2/keyEventStore.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, memberSealingPubKey, until, teardown } from './support/pairRealAgents.js';
import { openSealed, newPod } from './support/restoredOwner.js';

describe('put out of a sealed circle and let in again on the same address', () => {
  let relay; let anna; let bea; let dan; const nodes = [];
  const boot = async (name) => {
    const ref = {};
    ref.node = await bootRealAgentNode(name, {
      agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) },
      verifyChatBinding: rosterBindingVerifier((a, o, x) => ref.node.agent.callSkill(a, o, x)),
    });
    nodes.push(ref.node); return ref.node;
  };
  beforeAll(async () => {
    relay = await startJourneyRelay();
    anna = await boot('anna'); bea = await boot('bea'); dan = await boot('dan');
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  }, 60_000);
  afterAll(async () => { await teardown(...nodes).catch(() => {}); await relay?.close?.(); });

  for (const by of ['the owner', 'another admin']) it(`put out by ${by}: they read again`, async () => {
    const pin = (n, op, args) => n.agent.callSkill('pinboard', op, args);
    const { groupId } = await createCircle(anna, { name: `Put out by ${by}` });
    for (const [handle, n] of [['bea', bea], ['dan', dan]]) await joinExistingCircle(anna, n, { groupId, handle });
    await bindCircleAddresses(nodes, groupId);
    const p = await openSealed(anna, groupId, { vault: new VaultMemory(), pod: newPod() });
    const priv = (n) => n.agent.circleSealingKeyPairFor(groupId).privateKey;
    // Dan's strategy is null while no key event he can OPEN reached him: a key event that arrived is not yet one he holds
    const danStrategy = () => strategyFromKeyLog({ events: dan.keyEventStore.list(groupId), groupId, posture: 'p2', privateKey: priv(dan) });
    const danSeals = () => danStrategy()?.seal('soup') ?? null;
    const beaReads = (text) => {
      try { return openAcrossKeyChain(text, readKeyChain(bea.keyEventStore.list(groupId), { groupId, opener: makeOpener(priv(bea)) })) === 'soup'; } catch { return false; }
    };
    const soon = (check, what) => until(async () => ((await check()) ? true : null), { timeout: 20_000, step: 100 }).then((r) => expect(r, what).toBe(true));
    await soon(() => beaReads(danSeals()), 'the first key never reached both Dan and Bea (she did not read to begin with: this proves nothing)');

    const address = memberSealingPubKey(bea, groupId);
    const listed = async () => (await p.controlAgent.keyStore.read()).recipients.includes(address);
    if (by === 'another admin') {
      await pin(anna, 'setMemberRole', { groupId, memberWebid: dan.pubKey, role: 'admin' });
      await soon(async () => (await pin(dan, 'listGroupMembers', { groupId })).members.find((m) => m.webid === dan.pubKey)?.role === 'admin', 'he is no admin');
    }
    const out = await pin(by === 'the owner' ? anna : dan, 'removeMember', { groupId, memberWebid: bea.pubKey });
    expect(out.revoked, JSON.stringify(out)).toBe(true);
    await soon(async () => { await anna.circleControlAgentRouter.audienceRound(groupId); return !(await listed()); }, 'she was never taken out of the key');
    await soon(() => dan.keyEventStore.list(groupId).some((e) => !e.recipients.includes(address)), 'the new key never reached the others');
    const sealedAfter = danSeals();
    expect(sealedAfter, 'Dan holds no key he seals with: her not reading would prove nothing').toBeTruthy();
    expect(beaReads(sealedAfter), 'put out, and she still reads').toBe(false);

    expect((await pin(anna, 'rotateMyGroupCode', { groupId })).code, 'no new invite').toBeTruthy();   // the old one refuses her
    const again = await joinExistingCircle(anna, bea, { groupId, handle: 'bea' });
    expect(again.joined?.ok, JSON.stringify(again.joined)).toBe(true);
    expect(memberSealingPubKey(bea, groupId), 'another address: this proves nothing').toBe(address);
    await soon(() => beaReads(danSeals()), 'let in again, and she reads nothing');
  }, 90_000);
});
