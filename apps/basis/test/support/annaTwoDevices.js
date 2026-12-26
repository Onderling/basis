/**
 * Anna's two devices and Bea, over a real relay — the composition the sibling-carry tests need: Anna's phone and her
 * always-on device (enrolled from the phrase, the same person), Bea a circle member, all three in one circle with each
 * device's proven per-circle address announced and the roster seeded on the enrolled device. What the sibling set
 * reads is then exactly what production reads.
 *
 * `byOffer: true` enrols the second device as the shells do, by the phone's enrol offer: it is then a full member of the
 * circle there (its rules row, so `listMyCircles` names it) and follows the profile's facts. Without it the device has
 * the roster only, and the contact door on it knows no member of the circle.
 */
import { expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown, shareDeviceRecords } from './pairRealAgents.js';
import { EventLog } from '../../src/eventLog.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';

// The enrolling device's first words to its sibling speak as the PERSON (its per-circle address is on nobody's roster yet).
export const SEND = { hold: true, firstSendTimeoutMs: 4000, retryDelays: [], asPerson: true };

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

export async function bootAnnaTwoDevices({ setGroup = null, agentOpts = {}, nodeOpts = {}, byOffer = false }) {
  const relay = await startJourneyRelay();
  const relayUrl = relay.url;
  const vaults = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() });
  const logs = {};
  const log = (who) => { logs[who] = new EventLog({ initial: [], muted: [] }); return { deviceLog: logs[who] }; };
  const A = await bootRealAgentNode('phone', { ...nodeOpts, agentOpts: { ...vaults(), ...log('A'), ...agentOpts } });
  const B = await bootRealAgentNode('bea', { ...nodeOpts, agentOpts: { ...log('B'), ...agentOpts } });
  await connectNodesOverRelay([A, B], { relayUrl });
  const { groupId: group } = await pairCircle(A, B, { setId: setGroup, name: 'Anna en Bea', handle: 'bea' });
  await bindCircleAddresses([A, B], group);

  const offerStorage = memStorage();
  const secondVaults = { ...vaults(), ...(byOffer ? { registryBackend: createMemoryBackend(), enrollOfferStorage: offerStorage } : {}) };
  if (byOffer) expect((await stashEnrollOffer(offerStorage, (await A.agent.callSkill('household', 'buildEnrollOffer', {})).uri)).ok).toBe(true);
  const pre = await bootRealAgentNode('always-on-pre', { agentOpts: secondVaults });
  const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'always-on' })).ok).toBe(true);
  await teardown(pre);
  const A2 = await bootRealAgentNode('always-on', { ...nodeOpts, agentOpts: { ...secondVaults, ...log('A2'), ...agentOpts } });
  expect(A2.pubKey, 'the second device is the same person').toBe(A.pubKey);
  await connectNodesOverRelay([A2], { relayUrl });
  if (byOffer) {
    const consumed = await consumeEnrollOffer({
      agent: A2.agent, callSkill: (a, o, x) => A2.agent.callSkill(a, o, x), sendPeerMessage: (to, p, o) => A2.agent.sendPeerMessage(to, p, o),
      storage: offerStorage, registerCirclePresence: (ids) => bindCircleAddresses([A2], ...(ids ?? [group])),
    });
    expect(consumed.circles?.find((c) => c.circleId === group)?.ok, `the second device took up the circle: ${JSON.stringify(consumed)}`).toBe(true);
  }
  await bindCircleAddresses([A2], group);

  // ONE ADDRESS PER PERSONA PER CIRCLE: Anna's two devices share the circle address, so they meet through the device map
  // (what an enrol offer introduces), and the roster seed is asked of the phone at its DEVICE address.
  expect(A2.agent.circleAddressFor(group), 'one address for Anna in the circle').toBe(A.agent.circleAddressFor(group));
  await shareDeviceRecords([A, A2], 'default');
  const seedRequest = await A2.agent.rosterSeed.buildRequest(group, A2.agent.ownDeviceAddress('default'));
  await A2.agent.sendPeerMessage(A.agent.ownDeviceAddress('default'), seedRequest, { circleId: group });
  expect(await until(async () => {
    const res = await A2.agent.callSkill('pinboard', 'listGroupMembers', { groupId: group });
    return (res?.members ?? []).some((m) => m.webid === B.pubKey) ? true : null;
  }, { timeout: 20000, step: 100 }), 'the always-on device never received the roster seed').toBe(true);
  // …and, enrolled by the offer, the circle is one of ITS circles only once the governance catch-up from the phone has
  // brought the rules row (enrollOffer.js step 4). Until then its contact door finds no persona behind the circle
  // address and holds a member's turn there as a stranger's request: the boot is not done before that row is here.
  if (byOffer) {
    expect(await until(async () => {
      const mine = (await A2.agent.callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [];
      return mine.some((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id)) === group) ? true : null;
    }, { timeout: 20000, step: 100 }), 'the always-on device never listed the circle as its own').toBe(true);
  }
  return { relay, A, B, A2, logs, phrase, close: async () => { await teardown(A, B, A2); await relay?.close?.(); } };
}
