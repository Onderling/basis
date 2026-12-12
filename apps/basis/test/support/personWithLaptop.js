/**
 * Anna's phone, her FULL laptop (enrolled through the real offer: it holds her circle root and presents her address) and
 * Bea, in one sealed circle over a real relay. The laptop has the adversary's behaviours (adversaryNode.js): it is the
 * attacker of a walk about a person's own device.
 */
import { expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startJourneyRelay } from './testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, sealCircleViaProducer, until, teardown } from './pairRealAgents.js';
import { asAdversary } from './adversaryNode.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';
import { EventLog } from '../../src/eventLog.js';

// every circle lane a device could write on, as the shells compose them (the items lane is opt-in here)
const opts = (agentOpts = {}) => ({ itemsLane: true, agentOpts: { allowAddressFallback: false, deviceLog: new EventLog({ initial: [], muted: [] }), ...agentOpts } });
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

/** @returns {Promise<{relay, phone, bea, laptop, phrase: string}>} */
export async function bootPersonWithLaptop(setId) {
  const relay = await startJourneyRelay();
  const [phone, bea] = await Promise.all([bootRealAgentNode('phone', opts({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() })), bootRealAgentNode('bea', opts())]);
  await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
  const { groupId: circleId } = await createCircle(phone, { setId, name: 'R' });
  const bindKeys = (node) => bindCircleAddressKeysFor({ agent: node.agent, circleId });
  expect((await joinExistingCircle(phone, bea, { groupId: circleId, handle: 'bea' })).joined.ok).toBe(true);
  await bindCircleAddresses([phone, bea], circleId);
  await Promise.all([phone, bea].map(bindKeys));
  await sealCircleViaProducer({ admin: phone, members: [bea], groupId: circleId });
  expect(await until(() => (bea.keyEventStore.list(circleId).length > 0 ? true : null), { timeout: 10_000, step: 50 })).toBe(true);

  // the laptop: a FULL device of Anna's, enrolled through the real offer (it holds the circle root)
  const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  const offer = await phone.agent.callSkill('household', 'buildEnrollOffer', {});
  const storage = memStorage();
  expect((await stashEnrollOffer(storage, offer.uri)).ok).toBe(true);
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const pre = await bootRealAgentNode('laptop-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
  expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'laptop' })).ok).toBe(true);
  await teardown(pre);
  const laptop = asAdversary(await bootRealAgentNode('laptop', opts(vaults)));
  await connectNodesOverRelay([laptop], { relayUrl: relay.url });
  await bindCircleAddresses([laptop], circleId);
  const consumed = await consumeEnrollOffer({
    agent: laptop.agent, callSkill: (a, o, x) => laptop.agent.callSkill(a, o, x),
    sendPeerMessage: (to, p, o) => laptop.agent.sendPeerMessage(to, p, o), storage,
  });
  expect(consumed.circles?.find((c) => c.circleId === circleId)?.ok, JSON.stringify(consumed)).toBe(true);
  laptop.adversary.person = phone.pubKey;
  // the person's member key, which every device of theirs holds: what a thief reads off the laptop
  laptop.adversary.memberKey = laptop.agent.sa.agent.identity;
  await bindKeys(laptop);
  return { relay, phone, bea, laptop, phrase };
}
