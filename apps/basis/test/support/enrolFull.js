/** Another FULL device of a person, enrolled through the real offer and joined to a circle over a real relay. */
import { expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { bootRealAgentNode, connectNodesOverRelay, bindCircleAddresses, teardown } from './pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';
import { EventLog } from '../../src/eventLog.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

/** Another FULL device of Anna's, enrolled through the real offer (it holds her circle root), joined to `circle`. */
export async function enrolFull({ A, label, relay, circle, phrase }) {
  const built = await A.agent.callSkill('household', 'buildEnrollOffer', {});
  expect(built.ok, JSON.stringify(built)).toBe(true);
  const storage = memStorage();
  expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const pre = await bootRealAgentNode(`${label}-pre`, { agentOpts: { ...vaults, enrollOfferStorage: storage } });
  expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label })).ok).toBe(true);
  await teardown(pre);
  const node = await bootRealAgentNode(label, { agentOpts: { ...vaults, enrollOfferStorage: storage, deviceLog: new EventLog({ initial: [], muted: [] }) } });
  await connectNodesOverRelay([node], { relayUrl: relay.url });
  await bindCircleAddresses([node], circle);
  const consumed = await consumeEnrollOffer({
    agent: node.agent, callSkill: (a, o, x) => node.agent.callSkill(a, o, x),
    sendPeerMessage: (to, p, o) => node.agent.sendPeerMessage(to, p, o), storage,
  });
  expect(consumed.circles?.find((c) => c.circleId === circle)?.ok, JSON.stringify(consumed)).toBe(true);
  return node;
}
